mod chat;
mod cv;
mod database;
mod document;
pub mod document_analysis;
mod entities;
mod managed_file;
pub mod ollama;
mod ollama_runtime;
pub mod pdf;
mod profile;
mod regex_extraction;
mod search;
mod vault;

use tauri::Manager;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .invoke_handler(tauri::generate_handler![
            vault::get_vault_status,
            vault::pick_vault_folder,
            vault::select_vault,
            profile::get_profile,
            profile::save_profile,
            profile::save_profile_photo,
            profile::get_profile_photo,
            profile::remove_profile_photo,
            document::prepare_document,
            document::store_document,
            document::list_documents,
            document::list_academic_options,
            document::update_document,
            document::delete_document,
            ollama::check_ollama,
            ollama::analyze_pdf_text,
            ollama::translate_cv_content,
            ollama_runtime::get_ollama_runtime_status,
            ollama_runtime::retry_ollama_setup,
            document::open_document,
            document::reveal_document,
            document::save_report_pdf,
            cv::generate_cv_pdf,
            chat::reply_to_chat
        ])
        .setup(|app| {
            if let Ok(resource_dir) = app.path().resource_dir() {
                pdf::set_resource_dir(resource_dir);
            }
            let data_dir = app.path().app_data_dir()?;
            std::fs::create_dir_all(&data_dir)?;
            let home_dir = app.path().home_dir()?;
            let vault_state = tauri::async_runtime::block_on(vault::initialize_startup_vault(
                &data_dir,
                &home_dir,
            ));
            let embedding_worker = search::EmbeddingWorker::default();
            embedding_worker.start(vault_state.clone());
            let ollama_runtime = ollama_runtime::OllamaRuntime::new(data_dir);
            ollama_runtime.start(app.handle().clone());
            app.manage(document::StagedDocuments::default());
            app.manage(embedding_worker);
            app.manage(ollama_runtime);
            app.manage(vault_state);
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("error while building tauri application")
        .run(|app_handle, event| {
            if let tauri::RunEvent::Exit = event {
                app_handle.state::<ollama_runtime::OllamaRuntime>().shutdown();
            }
        });
}
