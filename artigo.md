# Certdex: catalogação desktop offline de certificados e documentos com extração híbrida e modelo local

## 1. Introdução

Estudantes e profissionais acumulam certificados de cursos, eventos, projetos e publicações ao longo da carreira. Esses comprovantes ficam soltos em PDFs ou imagens, formatos voltados à aparência da página e difíceis de consultar de modo estruturado \cite{atagong_2025}. Para comprovar horas ou atualizar o currículo, conferir datas, cargas horárias e instituições exige abrir dezenas de arquivos e copiar tudo à mão.

Extratores baseados só em regras fixas falham diante dos leiautes variados de cada instituição \cite{chow_2026}. Enviar certificados pessoais ou artigos para a nuvem expõe dados sensíveis, gera custo recorrente e depende de internet \cite{souza_neto_2026, dincer_2026}. Modelos de linguagem pequenos (SLMs) rodam localmente com privacidade, mas podem inventar valores quando analisam documentos inteiros sozinhos \cite{bornet_2026, goncalves_2025}.

Este trabalho apresenta o Certdex, um aplicativo desktop offline para catalogar certificados e documentos em PDF, PNG e JPG em computadores comuns. O sistema une leitura direta de texto, reconhecimento óptico de caracteres (OCR), expressões regulares e o modelo local `qwen3.5:2b` via Ollama. Os dados sugeridos passam por checagem no texto original e revisão do usuário antes da gravação em SQLite.

A Seção 2 define os objetivos, a Seção 3 traz a revisão e os trabalhos correlatos, a Seção 4 descreve o processo e o funcionamento, a Seção 5 discute resultados e limites, e a Seção 6 conclui.

## 2. Objetivos

O objetivo geral é projetar, construir e validar funcionalmente o Certdex, um aplicativo desktop offline para catalogar certificados e documentos em PDF e imagem com expressões regulares e um modelo de linguagem local.

Os objetivos específicos são:

1. Construir a leitura local de PDFs, PNG e JPG, unindo extração direta de texto e fallback de OCR em português, inglês e espanhol.
2. Integrar um pipeline híbrido que extraia campos objetivos por regex e limite o modelo `qwen3.5:2b` a cinco campos semânticos em JSON fechado.
3. Implementar checagem literal pós-modelo (*grounding*), bloqueio de duplicatas por SHA-256, revisão no formulário e persistência em SQLite com busca textual e vetorial.
4. Validar o aplicativo quanto a relatórios em PDF, currículos em LaTeX, suporte a três idiomas e testes automatizados no backend e no frontend.

## 3. Revisão bibliográfica

O formato PDF concentra grande parte dos documentos digitais por preservar o visual da página, sem guardar dados em campos estruturados \cite{atagong_2025}. Em PDFs digitais, o utilitário `pdftotext` lê o texto embutido diretamente \cite{chow_2026, atagong_2025}. Em arquivos escaneados ou fotos, recorre-se ao OCR, comumente com o Tesseract \cite{atagong_2025}.

O OCR transforma imagens em texto, mas perde precisão em baixa resolução ou páginas rotacionadas e desconhece o papel de cada trecho \cite{loukil_2024, perot_2024, atagong_2025}. Modelos de linguagem (LLMs) lidam melhor com vocabulários e leiautes distintos \cite{chow_2026, loukil_2024}. Mesmo assim, falhas de OCR e textos longos elevam o ruído na extração \cite{lucena_2026, loukil_2024, goncalves_2025}.

Rodar modelos na própria máquina mantém documentos privados fora da rede e dispensa internet \cite{chow_2026, souza_neto_2026, dincer_2026}. Modelos pequenos reduzem custos operacionais e cabem em computadores domésticos \cite{dincer_2026, goncalves_2025}. A família Qwen3 cobre 119 idiomas e permite desativar o raciocínio passo a passo para responder mais rápido \cite{qwen_2025}.

Para caber na memória local, esses modelos usam pesos quantizados, cujo equilíbrio costuma ficar em 4 bits \cite{bornet_2026}. Modelos compactos perdem mais qualidade sob compressão e erram mais quando assumem tarefas amplas \cite{bornet_2026, goncalves_2025}.

O formato JSON facilita gravar dados extraídos em bancos relacionais \cite{rosa_2026, atagong_2025}. Impor um esquema JSON fechado e exigir `null` para campos ausentes evita saídas inválidas e reduz omissões \cite{bornet_2026, perot_2024, goncalves_2025}. Ainda assim, JSON válido não impede o modelo de inventar ou reescrever títulos \cite{rosa_2026}. Por isso, combinam-se restrições no prompt, checagem literal (*grounding*) e revisão humana \cite{chow_2026, perot_2024, souza_neto_2026}.

O Certdex une backend em Rust (`edition 2024`) com Tauri `2` (`@tauri-apps/cli` `^2`) e frontend em React `^19.1.0`, TypeScript `~6.0.3`, Vite `^8.0.16` e `jspdf` `^4.2.1`. O banco local usa SQLite com `sqlx` `0.9.0`, `tokio` `1`, `unicode-normalization` `0.1` e `FTS5`.

A leitura documental usa `poppler-utils` (`pdftotext` e `pdftoppm`), Tesseract, `image` `0.25` e `regex` `1`. O cliente do Ollama usa `reqwest` `0.13.5` e `serde_json` `1`, com `qwen3.5:2b` na extração e `embeddinggemma` nos vetores de busca \cite{souza_neto_2026, qwen_2025}. Currículos opcionais em PDF usam `pdflatex`.

### Trabalhos correlatos

Cinco estudos recentes usam modelos locais em PDFs. Na área financeira, tratam faturas e extratos \cite{chow_2026, loukil_2024}. No meio acadêmico e jurídico, processam boletins, artigos e processos \cite{lucena_2026, souza_neto_2026, goncalves_2025}.

| Trabalho | Documentos | Modelo | Execução local | OCR | Saída | Validação | Idiomas |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| Loukil et al. (2024) \cite{loukil_2024} | Faturas e recibos | Llama 3 (8B), Mistral (7B) | Ollama | Tesseract, DocTR | JSON via prompt | Pydantic | Inglês |
| Gonçalves e Silva Jr. (2025) \cite{goncalves_2025} | Boletins e PDFs | Qwen 2.5, Llama 3.2, Phi 3 (0,5B a 3,8B) | Ollama e n8n | Não | JSON Schema | Nulos e regex | Português |
| Chow, Hung e Man (2026) \cite{chow_2026} | Extratos bancários | Mistral 7B e visão | LM Studio, n8n | Texto ou visão | JSON para Excel | Pós-checagem | Inglês e chinês |
| Souza Neto (2026) \cite{souza_neto_2026} | Artigos | Llama 3.2 (3B), `nomic-embed-text` | Ollama, SQLite | Não | Texto livre (RAG) | Revisão humana | Inglês e português |
| Lucena e Dorneles (2026) \cite{lucena_2026} | Processos jurídicos | Qwen 2.5 (72B), Llama 3.3 (70B), Gemma 3 (27B) | Local com RAG | Não informado | JSON via prompt | RAG | Português |
| Certdex (este trabalho) | Certificados (PDF, PNG, JPG) | `qwen3.5:2b`, `embeddinggemma` | Tauri, Ollama, SQLite | `pdftotext`, `pdftoppm`, Tesseract | JSON Schema, regex | Checagem literal, revisão | Português, inglês, espanhol |

Modelos de 27B a 72B exigem hardware distante de máquinas pessoais, enquanto respostas livres com 3B tiveram baixa precisão \cite{lucena_2026, souza_neto_2026}. Pipelines enxutos com pré-processamento e esquema JSON atendem melhor máquinas modestas \cite{chow_2026, loukil_2024, goncalves_2025}. O Certdex segue essa linha em três idiomas, unindo regex, modelo de 2B, OCR e checagem literal.

## 4. Desenvolvimento

O projeto adotou o modelo incremental de Pressman e Maxim \cite{pressman_2021}. Nesse processo, comunicação, planejamento, modelagem, construção e entrega repetem-se em ciclos curtos que geram versões operacionais progressivas \cite{pressman_2021}. Isso permitiu validar cada camada antes de ampliar o escopo \cite{pressman_2021}.

Os incrementos iniciais entregaram a base desktop com SQLite, perfil do usuário e cadastro manual de PDFs. Nessa fase, o app já organizava os arquivos em pastas locais e barrava duplicatas por SHA-256.

Os incrementos intermediários somaram leitura via `pdftotext`, OCR, conexão ao Ollama, regras de regex e suporte a PNG e JPG. Ciclos seguintes incluíram chat com busca híbrida, relatórios em PDF, três idiomas e currículo com geração em LaTeX e tradução local.

O incremento final elevou a confiabilidade do extrator segundo a literatura revisada. Entraram o filtro de *grounding* pós-modelo, o recorte de texto longo para o LLM, a extração de cidade e país por regex, o OCR em 200 DPI com mínimo de 80 caracteres úteis e a variável `CERTDEX_OLLAMA_MODEL` para trocar o modelo \cite{lucena_2026, bornet_2026, loukil_2024, perot_2024}.

De ponta a ponta, o frontend React controla formulários e filtros, enquanto o backend Rust lê arquivos, aciona ferramentas externas, consulta o Ollama e grava no banco. Ao escolher um arquivo, o sistema valida o formato binário, calcula o SHA-256 contra duplicatas e tenta extrair texto digital via `pdftotext` \cite{chow_2026, atagong_2025}.

Se o texto útil tiver menos de 80 caracteres ou o arquivo for imagem, o sistema corrige a rotação EXIF quando necessário, renderiza páginas em escala de cinza a 200 DPI com `pdftoppm` e roda o Tesseract (em paralelo em PDFs multipágina) em português, inglês e espanhol \cite{loukil_2024}.

Com o texto extraído, expressões regulares percorrem o arquivo todo para preencher oito campos objetivos: datas de início, fim e emissão (com checagem de calendário), carga horária (filtrando horários de relógio), cidade, país, código verificador e URL de validação.

Depois, o sistema envia até 6.000 caracteres (4.000 iniciais e 2.000 finais) ao `qwen3.5:2b` local, com temperatura zero e raciocínio desligado \cite{lucena_2026, qwen_2025}. Um esquema JSON fechado restringe a resposta a cinco campos semânticos (tipo, título, papel, instituição e evento), exigindo `null` quando o dado falta \cite{bornet_2026, perot_2024, goncalves_2025}.

Na pós-validação, o backend limpa valores vazios ou `"N/A"` e exige que título, instituição e evento constem literalmente no texto extraído, ignorando acentos e maiúsculas \cite{perot_2024, rosa_2026}. No formulário, as sugestões preenchem só campos não editados manualmente \cite{souza_neto_2026, rosa_2026}.

Ao salvar, uma transação no SQLite grava os metadados e organiza o arquivo em subpastas por ano e instituição, desfazendo tudo em caso de falha. Organizações, eventos, pessoas e tags passam por normalização Unicode contra duplicatas. O índice `FTS5` atualiza na mesma transação, e uma tarefa em segundo plano gera vetores `embeddinggemma` em lote para busca semântica \cite{souza_neto_2026, atagong_2025}.

## 5. Resultados e discussão

O principal resultado é o Certdex funcionando como catalogador desktop offline. O software preenche até 13 campos de PDFs e imagens e entrega chat com busca híbrida, relatórios em PDF e currículos em LaTeX nos modelos acadêmico e profissional. Toda a interface e as exportações operam em português brasileiro (`pt-BR`), inglês (`en`) e espanhol uruguaio (`es-UY`), com tradução opcional do currículo via Ollama.

Na prática, o cadastro segue ágil mesmo quando a inferência local leva alguns segundos. Logo após ler o arquivo, o formulário mostra os campos de regex e fica livre para edição ou salvamento. Sugestões atrasadas após trocar de arquivo ou cancelar são descartadas. Mesmo sem Ollama ativo, o usuário lê textos, usa preenchimento por regex, cadastra dados, busca por palavras-chave, obtém contagens exatas e gera PDFs \cite{dincer_2026}.

A suíte automatizada soma 175 testes aprovados offline, sem falhas. No backend Rust, 103 testes passam offline (mais 1 teste opcional ignorado por exigir Ollama rodando), cobrindo PDF, OCR, regex nos três idiomas, esquema JSON, *grounding*, SQLite, busca, chat e currículos LaTeX. No frontend Node.js, 72 testes validam formulários, registro não bloqueante, filtros, chat, traduções, relatórios e perfil.

O projeto acompanha boas práticas da literatura. Resolver datas, horas e códigos por regex evita erros numéricos comuns em modelos pequenos \cite{souza_neto_2026, goncalves_2025}. O JSON fechado com `null`, o corte de 6.000 caracteres e o desligamento do raciocínio reduzem ruído no `qwen3.5:2b` \cite{lucena_2026, perot_2024, qwen_2025, goncalves_2025}. No chat, contagens diretas no SQLite bloqueiam invenções sobre quantidades \cite{souza_neto_2026}.

Dois compromissos técnicos merecem registro. O `qwen3.5:2b` em 4 bits sem raciocínio cabe em máquinas modestas, mas pode errar em textos ambíguos; em PCs maiores, `CERTDEX_OLLAMA_MODEL` permite trocar o modelo \cite{bornet_2026, qwen_2025, goncalves_2025}. Já o *grounding* literal barra invenções, porém pode descartar nomes válidos quando o OCR erra caracteres \cite{loukil_2024, perot_2024, rosa_2026}.

Por analisar texto linear sem coordenadas 2D nem modelo de visão, o extrator não lê logotipos gráficos, QR Codes sem URL impressa ou tabelas complexas \cite{chow_2026, perot_2024, atagong_2025}. Cidade e país dependem de padrões textuais, e pessoas e tags seguem manuais. No chat, contagens SQL cobrem o catálogo todo ou um ano isolado, e a busca vetorial só entra quando o `FTS5` retorna vazio. A instalação automática das dependências está pronta apenas no pacote `.deb` para Debian e Ubuntu, faltando instaladores equivalentes em Windows e macOS.

## 6. Conclusão

O Certdex mostra que é viável catalogar certificados e documentos de modo offline e privado em computadores comuns combinando um modelo pequeno com regras determinísticas. Dividir a extração entre oito campos por regex e cinco campos semânticos em JSON fechado, com checagem literal e revisão humana, reduz alucinações e mantém o sistema útil sem IA ativa.

Os quatro objetivos específicos foram atendidos no software entregue. O aplicativo reúne leitura de PDF e imagem com OCR em três idiomas, extração híbrida configurável, pós-validação com SQLite, busca híbrida, relatórios em PDF, currículos em LaTeX e 175 testes automatizados aprovados.

Como trabalhos futuros, planeja-se tolerar pequenas falhas de OCR no *grounding*, ler QR Codes nas páginas renderizadas e combinar busca lexical e vetorial mesmo com poucos acertos no `FTS5`. Também se prevê comparar modelos locais em acervos reais e empacotar as ferramentas de PDF e OCR para Windows e macOS.
