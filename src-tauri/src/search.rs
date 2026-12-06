use crate::ollama::{embedding_model, generate_embedding_at, generate_embeddings_at, local_endpoint};
use serde::Serialize;
use sqlx::{SqliteConnection, SqlitePool};
use std::{sync::Arc, time::Duration};
use tokio::{sync::Notify, time::timeout};

const MAX_RESULTS: usize = 10;
const MIN_SEMANTIC_SCORE: f64 = 0.25;
const EMBEDDING_BATCH_SIZE: usize = 16;
const EMBEDDING_RETRY_DELAY: Duration = Duration::from_secs(60);

#[derive(Default)]
pub(crate) struct EmbeddingWorker(Arc<Notify>);

impl EmbeddingWorker {
    pub(crate) fn start(&self, vault: crate::vault::VaultState) {
        let wake = self.0.clone();
        tauri::async_runtime::spawn(async move {
            let url = local_endpoint("embed");
            loop {
                let Some(pool) = vault.current_pool().await else {
                    wake.notified().await;
                    continue;
                };
                if matches!(index_pending_embeddings(&pool, &url).await, Ok(true)) {
                    wake.notified().await;
                } else {
                    let _ = timeout(EMBEDDING_RETRY_DELAY, wake.notified()).await;
                }
            }
        });
    }

    pub(crate) fn wake(&self) {
        self.0.notify_one();
    }
}

#[derive(Debug, Clone, Serialize, PartialEq)]
pub(crate) struct ChatDocumentResult {
    pub(crate) id: i64,
    pub(crate) title: Option<String>,
    pub(crate) document_type: String,
    pub(crate) organization: Option<String>,
    pub(crate) issue_date: Option<String>,
    pub(crate) file_path: String,
    pub(crate) score: f64,
    pub(crate) matched_by: String,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
pub(crate) struct ChatSearchResponse {
    pub(crate) query: String,
    pub(crate) results: Vec<ChatDocumentResult>,
    pub(crate) used_embeddings: bool,
}

#[derive(sqlx::FromRow)]
struct DocumentIndexRow {
    id: i64,
    title: Option<String>,
    r#type: String,
    role: Option<String>,
    organization: Option<String>,
    event: Option<String>,
    city: Option<String>,
    country: Option<String>,
    validation_code: Option<String>,
    extracted_text: Option<String>,
}

#[derive(sqlx::FromRow)]
struct DocumentMetaRow {
    id: i64,
    title: Option<String>,
    r#type: String,
    organization: Option<String>,
    issue_date: Option<String>,
    file_path: Option<String>,
}

pub(crate) async fn migrate(pool: &SqlitePool) -> Result<(), sqlx::Error> {
    sqlx::query(
        "CREATE TABLE IF NOT EXISTS document_embeddings (
            document_id INTEGER PRIMARY KEY REFERENCES documents(id) ON DELETE CASCADE,
            model TEXT NOT NULL,
            embedding BLOB NOT NULL,
            updated_at TEXT DEFAULT CURRENT_TIMESTAMP
        )",
    )
    .execute(pool)
    .await?;

    sqlx::query(
        "CREATE INDEX IF NOT EXISTS idx_document_embeddings_model ON document_embeddings(model)",
    )
    .execute(pool)
    .await?;

    sqlx::query(
        "CREATE VIRTUAL TABLE IF NOT EXISTS documents_fts USING fts5(
            document_id UNINDEXED,
            title,
            document_type,
            role,
            organization,
            event,
            people,
            tags,
            city,
            country,
            validation_code,
            extracted_text,
            tokenize='unicode61 remove_diacritics 2'
        )",
    )
    .execute(pool)
    .await?;

    let missing_ids: Vec<i64> = sqlx::query_scalar(
        "SELECT d.id FROM documents d WHERE NOT EXISTS (SELECT 1 FROM documents_fts f WHERE f.document_id = d.id)",
    )
    .fetch_all(pool)
    .await?;
    if !missing_ids.is_empty() {
        let mut connection = pool.acquire().await?;
        for id in missing_ids {
            sync_document_fts(&mut connection, id)
                .await
                .map_err(sqlx::Error::Protocol)?;
        }
    }
    Ok(())
}

async fn load_index_fields(
    connection: &mut SqliteConnection,
    document_id: i64,
) -> Result<Option<(DocumentIndexRow, String, String)>, String> {
    let row: Option<DocumentIndexRow> = sqlx::query_as(
        "SELECT d.id, d.title, d.type, d.role, o.name AS organization, e.name AS event, d.city, d.country, d.validation_code, d.extracted_text
         FROM documents d
         LEFT JOIN organizations o ON o.id = d.organization_id
         LEFT JOIN events e ON e.id = d.event_id
         WHERE d.id = ?",
    )
    .bind(document_id)
    .fetch_optional(&mut *connection)
    .await
    .map_err(|_| "database.error".to_string())?;
    let Some(row) = row else {
        return Ok(None);
    };
    let people_rows: Vec<(String, String)> = sqlx::query_as(
        "SELECT p.name, dp.role FROM document_people dp JOIN people p ON p.id = dp.person_id WHERE dp.document_id = ? ORDER BY p.name",
    )
    .bind(document_id)
    .fetch_all(&mut *connection)
    .await
    .map_err(|_| "database.error".to_string())?;
    let people = people_rows
        .into_iter()
        .map(|(name, role)| format!("{name} {role}"))
        .collect::<Vec<_>>()
        .join(" ");
    let tag_rows: Vec<String> = sqlx::query_scalar(
        "SELECT t.name FROM document_tags dt JOIN tags t ON t.id = dt.tag_id WHERE dt.document_id = ? ORDER BY t.name",
    )
    .bind(document_id)
    .fetch_all(&mut *connection)
    .await
    .map_err(|_| "database.error".to_string())?;
    let tags = tag_rows.join(" ");
    Ok(Some((row, people, tags)))
}

pub(crate) async fn sync_document_fts(
    connection: &mut SqliteConnection,
    document_id: i64,
) -> Result<(), String> {
    delete_document_fts(connection, document_id).await?;
    let Some((row, people, tags)) = load_index_fields(connection, document_id).await? else {
        return Ok(());
    };
    sqlx::query(
        "INSERT INTO documents_fts (
            document_id, title, document_type, role, organization, event, people, tags, city, country, validation_code, extracted_text
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
    )
    .bind(row.id)
    .bind(row.title.unwrap_or_default())
    .bind(row.r#type)
    .bind(row.role.unwrap_or_default())
    .bind(row.organization.unwrap_or_default())
    .bind(row.event.unwrap_or_default())
    .bind(people)
    .bind(tags)
    .bind(row.city.unwrap_or_default())
    .bind(row.country.unwrap_or_default())
    .bind(row.validation_code.unwrap_or_default())
    .bind(row.extracted_text.unwrap_or_default())
    .execute(&mut *connection)
    .await
    .map_err(|_| "database.error".to_string())?;
    Ok(())
}

pub(crate) async fn delete_document_fts(
    connection: &mut SqliteConnection,
    document_id: i64,
) -> Result<(), String> {
    sqlx::query("DELETE FROM documents_fts WHERE document_id = ?")
        .bind(document_id)
        .execute(&mut *connection)
        .await
        .map_err(|_| "database.error".to_string())?;
    Ok(())
}

async fn build_document_search_text(
    connection: &mut SqliteConnection,
    document_id: i64,
) -> Result<Option<String>, String> {
    let Some((row, people, tags)) = load_index_fields(connection, document_id).await? else {
        return Ok(None);
    };
    let parts = [
        row.title.unwrap_or_default(),
        row.r#type,
        row.role.unwrap_or_default(),
        row.organization.unwrap_or_default(),
        row.event.unwrap_or_default(),
        people,
        tags,
        row.city.unwrap_or_default(),
        row.country.unwrap_or_default(),
        row.validation_code.unwrap_or_default(),
        row.extracted_text.unwrap_or_default(),
    ];
    let combined = parts
        .into_iter()
        .map(|part| part.trim().to_string())
        .filter(|part| !part.is_empty())
        .collect::<Vec<_>>()
        .join("\n");
    Ok((!combined.is_empty()).then_some(combined))
}

fn encode_embedding(values: &[f32]) -> Vec<u8> {
    let mut bytes = Vec::with_capacity(values.len() * 4);
    for value in values {
        bytes.extend_from_slice(&value.to_le_bytes());
    }
    bytes
}

fn decode_embedding(bytes: &[u8]) -> Vec<f32> {
    bytes
        .as_chunks::<4>()
        .0
        .iter()
        .map(|chunk| f32::from_le_bytes(*chunk))
        .collect()
}

pub(crate) async fn delete_document_embedding(
    connection: &mut SqliteConnection,
    document_id: i64,
) -> Result<(), String> {
    sqlx::query("DELETE FROM document_embeddings WHERE document_id = ?")
        .bind(document_id)
        .execute(connection)
        .await
        .map_err(|_| "database.error".to_string())?;
    Ok(())
}

pub(crate) async fn save_document_embedding(
    connection: &mut SqliteConnection,
    document_id: i64,
    model: &str,
    embedding: &[f32],
) -> Result<(), String> {
    let blob = encode_embedding(embedding);
    sqlx::query(
        "INSERT INTO document_embeddings (document_id, model, embedding, updated_at)
         VALUES (?, ?, ?, CURRENT_TIMESTAMP)
         ON CONFLICT(document_id) DO UPDATE SET
            model = excluded.model,
            embedding = excluded.embedding,
            updated_at = CURRENT_TIMESTAMP",
    )
    .bind(document_id)
    .bind(model)
    .bind(blob)
    .execute(connection)
    .await
    .map_err(|_| "database.error".to_string())?;
    Ok(())
}

pub(crate) async fn index_pending_embeddings(pool: &SqlitePool, url: &str) -> Result<bool, String> {
    let model = embedding_model();
    let ids: Vec<i64> = sqlx::query_scalar(
        "SELECT d.id FROM documents d
         LEFT JOIN document_embeddings e ON e.document_id = d.id AND e.model = ?
         WHERE e.document_id IS NULL ORDER BY d.id DESC",
    )
    .bind(&model)
    .fetch_all(pool)
    .await
    .map_err(|_| "database.error".to_string())?;
    for chunk in ids.chunks(EMBEDDING_BATCH_SIZE) {
        let batch = {
            let mut transaction = pool
                .begin()
                .await
                .map_err(|_| "database.error".to_string())?;
            let mut items = Vec::with_capacity(chunk.len());
            for &id in chunk {
                if let Some(text) = build_document_search_text(&mut transaction, id).await? {
                    items.push((id, text));
                }
            }
            transaction
                .commit()
                .await
                .map_err(|_| "database.error".to_string())?;
            items
        };
        if batch.is_empty() {
            continue;
        }
        let inputs: Vec<&str> = batch.iter().map(|(_, text)| text.as_str()).collect();
        let Ok(embeddings) = generate_embeddings_at(url, &inputs, 60).await else {
            return Ok(false);
        };
        let mut transaction = pool
            .begin_with("BEGIN IMMEDIATE")
            .await
            .map_err(|_| "database.error".to_string())?;
        for ((document_id, text), embedding) in batch.into_iter().zip(embeddings) {
            let current_text = build_document_search_text(&mut transaction, document_id).await?;
            if current_text.as_deref() == Some(text.as_str()) {
                save_document_embedding(&mut transaction, document_id, &model, &embedding)
                    .await?;
            }
        }
        transaction
            .commit()
            .await
            .map_err(|_| "database.error".to_string())?;
    }
    Ok(true)
}

pub(crate) fn sanitize_fts_query(query: &str) -> String {
    let mut tokens: Vec<String> = query
        .split(|character: char| !character.is_alphanumeric())
        .filter(|token| !token.is_empty())
        .map(str::to_lowercase)
        .filter(|token| {
            !matches!(
                token.as_str(),
                "a" | "an" | "and" | "are" | "as" | "at" | "cual" | "cuales" | "cuál" | "cuáles"
                    | "da" | "de" | "del" | "do" | "dos" | "e" | "el" | "elas" | "eles"
                    | "ellas" | "ellos" | "em" | "en" | "es" | "esas" | "esos" | "essas"
                    | "esses" | "eu" | "for" | "from" | "have" | "i" | "in" | "is" | "la"
                    | "las" | "los" | "me" | "meu" | "meus" | "mi" | "minha" | "mis" | "my"
                    | "na" | "no" | "o" | "of" | "os" | "para" | "por" | "que" | "qual"
                    | "qué" | "quais" | "sao" | "são" | "se" | "son" | "su" | "tem" | "tenho"
                    | "tengo" | "teu" | "the" | "to" | "tu" | "um" | "uma" | "un" | "una"
                    | "você" | "what" | "which" | "with" | "y" | "yo" | "you" | "your"
            )
        })
        .collect();
    let generic_document_term = |word: &str| {
        matches!(
            word,
            "certificate" | "certificates" | "certificado" | "certificados"
                | "document" | "documents" | "documento" | "documentos"
        )
    };
    if tokens.iter().any(|word| !generic_document_term(word)) {
        tokens.retain(|word| !generic_document_term(word));
    }
    tokens
        .iter()
        .map(|token| format!("\"{token}\"*"))
        .collect::<Vec<_>>()
        .join(" OR ")
}

pub(crate) fn cosine_similarity(a: &[f32], b: &[f32]) -> f64 {
    if a.is_empty() || a.len() != b.len() {
        return 0.0;
    }
    let mut dot = 0.0_f64;
    let mut norm_a = 0.0_f64;
    let mut norm_b = 0.0_f64;
    for (&x, &y) in a.iter().zip(b.iter()) {
        let xf = f64::from(x);
        let yf = f64::from(y);
        dot += xf * yf;
        norm_a += xf * xf;
        norm_b += yf * yf;
    }
    let denom = norm_a.sqrt() * norm_b.sqrt();
    if denom == 0.0 {
        0.0
    } else {
        (dot / denom).clamp(0.0, 1.0)
    }
}

async fn hydrate_search_results(
    pool: &SqlitePool,
    scored: Vec<(i64, f64)>,
    used_embeddings: bool,
) -> Result<Vec<ChatDocumentResult>, String> {
    let mut results = Vec::with_capacity(scored.len());
    for (id, score) in scored {
        let (score, matched_by) = if used_embeddings {
            (score, "semantic")
        } else {
            (-score, "keyword")
        };
        if let Some(result) = document_result(pool, id, score, matched_by).await? {
            results.push(result);
        }
    }
    Ok(results)
}

pub(crate) async fn search_keyword_documents(
    pool: &SqlitePool,
    query: &str,
) -> Result<ChatSearchResponse, String> {
    let trimmed = query.trim();
    if trimmed.is_empty() {
        return Err("search.empty_query".into());
    }

    let fts_query = sanitize_fts_query(trimmed);
    let scored: Vec<(i64, f64)> = if fts_query.is_empty() {
        Vec::new()
    } else {
        sqlx::query_as(
            "SELECT document_id, bm25(documents_fts) AS rank
             FROM documents_fts WHERE documents_fts MATCH ?
             ORDER BY rank, document_id DESC LIMIT ?",
        )
        .bind(&fts_query)
        .bind(MAX_RESULTS as i64)
        .fetch_all(pool)
        .await
        .map_err(|_| "database.error".to_string())?
    };

    let results = hydrate_search_results(pool, scored, false).await?;
    Ok(ChatSearchResponse {
        query: trimmed.to_string(),
        results,
        used_embeddings: false,
    })
}

pub(crate) async fn search_semantic_documents(
    pool: &SqlitePool,
    embed_url: &str,
    query: &str,
) -> Result<ChatSearchResponse, String> {
    let trimmed = query.trim();
    if trimmed.is_empty() {
        return Err("search.empty_query".into());
    }

    let fts_query = sanitize_fts_query(trimmed);
    let model = embedding_model();
    let mut used_embeddings = false;
    let scored = if !fts_query.is_empty()
        && sqlx::query_scalar::<_, bool>(
            "SELECT EXISTS(SELECT 1 FROM document_embeddings WHERE model = ?)",
        )
        .bind(&model)
        .fetch_one(pool)
        .await
        .map_err(|_| "database.error".to_string())?
        && let Ok(query_embedding) = generate_embedding_at(embed_url, trimmed, 5).await
    {
        used_embeddings = true;
        let rows: Vec<(i64, Vec<u8>)> = sqlx::query_as(
            "SELECT document_id, embedding FROM document_embeddings WHERE model = ?",
        )
        .bind(&model)
        .fetch_all(pool)
        .await
        .map_err(|_| "database.error".to_string())?;
        let mut matches: Vec<(i64, f64)> = rows
            .into_iter()
            .map(|(id, blob)| {
                (
                    id,
                    cosine_similarity(&query_embedding, &decode_embedding(&blob)),
                )
            })
            .filter(|(_, similarity)| *similarity >= MIN_SEMANTIC_SCORE)
            .collect();
        matches.sort_by(|a, b| b.1.total_cmp(&a.1).then_with(|| b.0.cmp(&a.0)));
        matches.truncate(MAX_RESULTS);
        matches
    } else {
        Vec::new()
    };

    let results = hydrate_search_results(pool, scored, used_embeddings).await?;
    Ok(ChatSearchResponse {
        query: trimmed.to_string(),
        results,
        used_embeddings,
    })
}

pub(crate) async fn search_documents(
    pool: &SqlitePool,
    embed_url: Option<&str>,
    query: &str,
) -> Result<ChatSearchResponse, String> {
    let keyword = search_keyword_documents(pool, query).await?;
    if !keyword.results.is_empty() {
        return Ok(keyword);
    }
    if let Some(embed_url) = embed_url {
        return search_semantic_documents(pool, embed_url, query).await;
    }
    Ok(keyword)
}

pub(crate) async fn document_result(
    pool: &SqlitePool,
    id: i64,
    score: f64,
    matched_by: &str,
) -> Result<Option<ChatDocumentResult>, String> {
    let row: Option<DocumentMetaRow> = sqlx::query_as(
        "SELECT d.id, d.title, d.type, o.name AS organization, COALESCE(d.issue_date, d.start_date, d.end_date) AS issue_date, d.file_path
         FROM documents d
         LEFT JOIN organizations o ON o.id = d.organization_id
         WHERE d.id = ?",
    )
    .bind(id)
    .fetch_optional(pool)
    .await
    .map_err(|_| "database.error".to_string())?;
    Ok(row.and_then(|row| {
        Some(ChatDocumentResult {
            id: row.id,
            title: row.title,
            document_type: row.r#type,
            organization: row.organization,
            issue_date: row.issue_date,
            file_path: row.file_path?,
            score,
            matched_by: matched_by.to_string(),
        })
    }))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;
    use std::net::TcpListener;

    async fn setup_pool() -> SqlitePool {
        let pool = SqlitePool::connect("sqlite::memory:").await.unwrap();
        crate::database::create_tables(&pool).await.unwrap();
        pool
    }

    async fn insert_doc(
        pool: &SqlitePool,
        doc_type: &str,
        title: &str,
        organization: Option<&str>,
        file_path: &str,
        extracted_text: &str,
    ) -> i64 {
        let org_id = if let Some(name) = organization {
            sqlx::query("INSERT OR IGNORE INTO organizations (name, normalized_name) VALUES (?, ?)")
                .bind(name)
                .bind(crate::entities::normalize_name(name))
                .execute(pool)
                .await
                .unwrap();
            Some(
                sqlx::query_scalar::<_, i64>("SELECT id FROM organizations WHERE normalized_name = ?")
                    .bind(crate::entities::normalize_name(name))
                    .fetch_one(pool)
                    .await
                    .unwrap(),
            )
        } else {
            None
        };
        let id = sqlx::query(
            "INSERT INTO documents (type, title, organization_id, file_path, extracted_text) VALUES (?, ?, ?, ?, ?)",
        )
        .bind(doc_type)
        .bind(title)
        .bind(org_id)
        .bind(file_path)
        .bind(extracted_text)
        .execute(pool)
        .await
        .unwrap()
        .last_insert_rowid();
        let mut conn = pool.acquire().await.unwrap();
        sync_document_fts(&mut conn, id).await.unwrap();
        id
    }

    fn mock_embed_server(responses: Vec<Vec<Vec<f32>>>) -> String {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let address = listener.local_addr().unwrap();
        std::thread::spawn(move || {
            for embeddings in responses {
                let (mut stream, _) = listener.accept().unwrap();
                let _ = crate::ollama::tests::read_http_body(&mut stream);
                let body = serde_json::json!({ "embeddings": embeddings }).to_string();
                write!(
                    stream,
                    "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
                    body.len(),
                    body
                )
                .unwrap();
            }
        });
        format!("http://{address}/api/embed")
    }

    fn unreachable_url() -> String {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let address = listener.local_addr().unwrap();
        drop(listener);
        format!("http://{address}/api/embed")
    }

    #[test]
    fn retries_pending_embeddings_without_blocking_keyword_search() {
        tauri::async_runtime::block_on(async {
            let pool = setup_pool().await;
            let id = insert_doc(
                &pool,
                "certificate",
                "Rust workshop",
                None,
                "/tmp/rust.pdf",
                "",
            )
            .await;

            assert!(
                !index_pending_embeddings(&pool, &unreachable_url())
                    .await
                    .unwrap()
            );
            let search = search_documents(&pool, None, "Rust").await.unwrap();
            assert_eq!(search.results[0].id, id);

            let url = mock_embed_server(vec![vec![vec![1.0, 0.5]]]);
            assert!(index_pending_embeddings(&pool, &url).await.unwrap());
            assert!(
                index_pending_embeddings(&pool, &unreachable_url())
                    .await
                    .unwrap()
            );
            let embedding: Vec<u8> = sqlx::query_scalar(
                "SELECT embedding FROM document_embeddings WHERE document_id = ?",
            )
            .bind(id)
            .fetch_one(&pool)
            .await
            .unwrap();
            assert_eq!(decode_embedding(&embedding), vec![1.0, 0.5]);
        });
    }

    #[test]
    fn discards_an_embedding_if_the_document_changes_during_inference() {
        tauri::async_runtime::block_on(async {
            let pool = setup_pool().await;
            let id = insert_doc(&pool, "certificate", "Old title", None, "/tmp/old.pdf", "").await;
            let listener = TcpListener::bind("127.0.0.1:0").unwrap();
            let url = format!("http://{}/api/embed", listener.local_addr().unwrap());
            let (request, received) = tokio::sync::oneshot::channel();
            let (release, wait) = std::sync::mpsc::channel();
            let server = std::thread::spawn(move || {
                let (mut stream, _) = listener.accept().unwrap();
                let body = crate::ollama::tests::read_http_body(&mut stream).unwrap();
                request.send(body).unwrap();
                wait.recv_timeout(Duration::from_secs(5)).unwrap();
                let body = r#"{"embeddings":[[1.0,0.5]]}"#;
                write!(stream, "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}", body.len()).unwrap();
            });
            let worker_pool = pool.clone();
            let worker = tauri::async_runtime::spawn(async move {
                index_pending_embeddings(&worker_pool, &url).await
            });
            let body = timeout(Duration::from_secs(5), received)
                .await
                .unwrap()
                .unwrap();
            assert!(body["input"][0].as_str().unwrap().contains("Old title"));

            let mut transaction = pool.begin_with("BEGIN IMMEDIATE").await.unwrap();
            sqlx::query("UPDATE documents SET title = 'New title' WHERE id = ?")
                .bind(id)
                .execute(&mut *transaction)
                .await
                .unwrap();
            delete_document_embedding(&mut transaction, id)
                .await
                .unwrap();
            sync_document_fts(&mut transaction, id).await.unwrap();
            transaction.commit().await.unwrap();

            release.send(()).unwrap();
            assert!(worker.await.unwrap().unwrap());
            server.join().unwrap();
            let count: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM document_embeddings")
                .fetch_one(&pool)
                .await
                .unwrap();
            assert_eq!(count, 0);
            assert!(
                index_pending_embeddings(&pool, &mock_embed_server(vec![vec![vec![0.5, 1.0]]]))
                    .await
                    .unwrap()
            );
        });
    }

    #[test]
    fn batches_pending_embeddings_in_single_requests_and_preserves_stale_checks() {
        tauri::async_runtime::block_on(async {
            let pool = setup_pool().await;
            let mut ids = Vec::new();
            for index in 0..3 {
                ids.push(
                    insert_doc(
                        &pool,
                        "certificate",
                        &format!("Batch doc {index}"),
                        None,
                        &format!("/tmp/batch-{index}.pdf"),
                        "",
                    )
                    .await,
                );
            }
            let listener = TcpListener::bind("127.0.0.1:0").unwrap();
            let url = format!("http://{}/api/embed", listener.local_addr().unwrap());
            let (sender, receiver) = std::sync::mpsc::channel();
            let server = std::thread::spawn(move || {
                let (mut stream, _) = listener.accept().unwrap();
                sender
                    .send(crate::ollama::tests::read_http_body(&mut stream).unwrap())
                    .unwrap();
                let body = serde_json::json!({
                    "embeddings": [[1.0, 0.0], [0.0, 1.0], [0.5, 0.5]]
                })
                .to_string();
                write!(
                    stream,
                    "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
                    body.len()
                )
                .unwrap();
            });
            assert!(index_pending_embeddings(&pool, &url).await.unwrap());
            server.join().unwrap();
            let request = receiver.recv().unwrap();
            assert_eq!(request["input"].as_array().unwrap().len(), 3);
            let stored_count: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM document_embeddings")
                .fetch_one(&pool)
                .await
                .unwrap();
            assert_eq!(stored_count, 3);

            sqlx::query("DELETE FROM document_embeddings")
                .execute(&pool)
                .await
                .unwrap();
            let changed_id = ids[0];
            let unchanged_id = ids[1];
            sqlx::query("DELETE FROM documents WHERE id = ?")
                .bind(ids[2])
                .execute(&pool)
                .await
                .unwrap();

            let listener = TcpListener::bind("127.0.0.1:0").unwrap();
            let url = format!("http://{}/api/embed", listener.local_addr().unwrap());
            let (req_tx, req_rx) = tokio::sync::oneshot::channel();
            let (rel_tx, rel_rx) = std::sync::mpsc::channel();
            let server = std::thread::spawn(move || {
                let (mut stream, _) = listener.accept().unwrap();
                let body = crate::ollama::tests::read_http_body(&mut stream).unwrap();
                req_tx.send(body).unwrap();
                rel_rx.recv_timeout(Duration::from_secs(5)).unwrap();
                let body = r#"{"embeddings":[[0.1,0.9],[0.9,0.1]]}"#;
                write!(
                    stream,
                    "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
                    body.len()
                )
                .unwrap();
            });
            let worker_pool = pool.clone();
            let worker = tauri::async_runtime::spawn(async move {
                index_pending_embeddings(&worker_pool, &url).await
            });
            let body = timeout(Duration::from_secs(5), req_rx).await.unwrap().unwrap();
            assert_eq!(body["input"].as_array().unwrap().len(), 2);

            let mut transaction = pool.begin_with("BEGIN IMMEDIATE").await.unwrap();
            sqlx::query("UPDATE documents SET title = 'Modified mid-batch' WHERE id = ?")
                .bind(changed_id)
                .execute(&mut *transaction)
                .await
                .unwrap();
            transaction.commit().await.unwrap();

            rel_tx.send(()).unwrap();
            assert!(worker.await.unwrap().unwrap());
            server.join().unwrap();

            let saved_ids: Vec<i64> =
                sqlx::query_scalar("SELECT document_id FROM document_embeddings")
                    .fetch_all(&pool)
                    .await
                    .unwrap();
            assert_eq!(saved_ids, vec![unchanged_id]);
        });
    }

    #[test]
    fn fts5_matches_ignoring_accents_and_handles_punctuation() {
        tauri::async_runtime::block_on(async {
            let pool = setup_pool().await;
            let doc_id = insert_doc(
                &pool,
                "certificate",
                "Certificação em Programação Rust",
                Some("IFSul São Paulo"),
                "/tmp/certs/rust.pdf",
                "Participação em oficina de computação.",
            )
            .await;

            let response = search_documents(
                &pool,
                Some(&unreachable_url()),
                "certificacao programacao sao paulo!",
            )
            .await
            .unwrap();
            assert!(!response.used_embeddings);
            assert_eq!(response.results.len(), 1);
            assert_eq!(response.results[0].id, doc_id);
            assert_eq!(response.results[0].file_path, "/tmp/certs/rust.pdf");
            assert_eq!(response.results[0].matched_by, "keyword");
            assert_eq!(response.query, "certificacao programacao sao paulo!");
        });
    }

    #[test]
    fn keyword_search_takes_precedence_over_embeddings() {
        tauri::async_runtime::block_on(async {
            let pool = setup_pool().await;
            let id1 = insert_doc(
                &pool,
                "course",
                "Machine Learning Foundations",
                Some("Coursera"),
                "/docs/ml.pdf",
                "Neural networks and gradient descent",
            )
            .await;
            let id2 = insert_doc(
                &pool,
                "certificate",
                "Web Accessibility Workshop",
                Some("W3C"),
                "/docs/a11y.pdf",
                "ARIA roles and keyboard navigation",
            )
            .await;

            let embed_url = mock_embed_server(vec![vec![
                vec![1.0, 0.0, 0.0],
                vec![0.0, 1.0, 0.0],
            ]]);
            assert!(index_pending_embeddings(&pool, &embed_url).await.unwrap());
            let _ = (id1, id2);

            let response = search_documents(&pool, Some("unused"), "deep learning")
                .await
                .unwrap();
            assert!(!response.used_embeddings);
            assert_eq!(response.results.len(), 1);
            assert_eq!(response.results[0].id, id1);
            assert_eq!(response.results[0].matched_by, "keyword");
            assert_eq!(response.results[0].file_path, "/docs/ml.pdf");
        });
    }

    #[test]
    fn backfills_existing_documents_into_fts_on_migrate() {
        tauri::async_runtime::block_on(async {
            let pool = SqlitePool::connect("sqlite::memory:").await.unwrap();
            crate::database::create_tables(&pool).await.unwrap();
            sqlx::query(
                "INSERT INTO documents (type, title, file_path, extracted_text) VALUES ('article', 'Ação Climática', '/docs/clima.pdf', 'Texto')",
            )
            .execute(&pool)
            .await
            .unwrap();
            sqlx::query("DELETE FROM documents_fts").execute(&pool).await.unwrap();

            migrate(&pool).await.unwrap();

            let response = search_documents(&pool, Some(&unreachable_url()), "acao climatica")
                .await
                .unwrap();
            assert_eq!(response.results.len(), 1);
            assert_eq!(response.results[0].file_path, "/docs/clima.pdf");
        });
    }

    #[test]
    fn returns_fixed_empty_reply_and_rejects_blank_queries() {
        tauri::async_runtime::block_on(async {
            let pool = setup_pool().await;
            assert_eq!(
                search_documents(&pool, Some(&unreachable_url()), "   ")
                    .await
                    .unwrap_err(),
                "search.empty_query"
            );

            let response = search_documents(&pool, Some(&unreachable_url()), "quantum")
                .await
                .unwrap();
            assert!(response.results.is_empty());
            assert_eq!(response.query, "quantum");
        });
    }

    #[test]
    fn semantic_only_matches_and_respects_similarity_threshold_and_limit() {
        tauri::async_runtime::block_on(async {
            let pool = setup_pool().await;
            let mut ids = Vec::new();
            for index in 0..12 {
                let id = insert_doc(
                    &pool,
                    "course",
                    &format!("Topic {index}"),
                    None,
                    &format!("/docs/topic-{index}.pdf"),
                    "Completely unrelated keywords",
                )
                .await;
                ids.push(id);
            }
            let low_id = insert_doc(
                &pool,
                "course",
                "Low Similarity",
                None,
                "/docs/low.pdf",
                "Unrelated",
            )
            .await;

            let model = embedding_model();
            for (index, id) in ids.iter().enumerate() {
                let weight = 1.0 - (index as f32) * 0.02;
                save_document_embedding(
                    &mut pool.acquire().await.unwrap(),
                    *id,
                    &model,
                    &[weight, 0.2, 0.0],
                )
                .await
                .unwrap();
            }
            save_document_embedding(
                &mut pool.acquire().await.unwrap(),
                low_id,
                &model,
                &[0.0, 1.0, 0.0],
            )
            .await
            .unwrap();

            let embed_url = mock_embed_server(vec![vec![vec![1.0, 0.0, 0.0]]]);
            let response = search_documents(&pool, Some(&embed_url), "conceptual inquiry")
                .await
                .unwrap();
            assert!(response.used_embeddings);
            assert_eq!(response.results.len(), MAX_RESULTS);
            assert!(response.results.iter().all(|item| item.matched_by == "semantic"));
            assert!(!response.results.iter().any(|item| item.id == low_id));

            assert_eq!(cosine_similarity(&[], &[1.0]), 0.0);
            assert_eq!(cosine_similarity(&[1.0], &[1.0, 0.0]), 0.0);
            assert_eq!(cosine_similarity(&[0.0, 0.0], &[1.0, 0.0]), 0.0);
        });
    }

    #[test]
    fn skips_semantic_search_for_stopword_only_queries() {
        tauri::async_runtime::block_on(async {
            let pool = setup_pool().await;
            let doc_id = insert_doc(
                &pool,
                "certificate",
                "São Paulo Workshop",
                Some("IFSul"),
                "/docs/sp.pdf",
                "Certificado em São Paulo",
            )
            .await;
            save_document_embedding(
                &mut pool.acquire().await.unwrap(),
                doc_id,
                &embedding_model(),
                &[1.0, 0.0],
            )
            .await
            .unwrap();

            for query in ["quais são?", "¿cuáles son?"] {
                assert_eq!(sanitize_fts_query(query), "");
                let response = search_documents(&pool, Some("unused"), query)
                    .await
                    .unwrap();
                assert!(response.results.is_empty(), "{query}");
                assert!(!response.used_embeddings, "{query}");
            }
        });
    }
}
