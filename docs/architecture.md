# Plano de Arquitetura — NossaGrana

Documento de referência com todas as decisões fechadas em conjunto para o desenvolvimento do **NossaGrana**.

---

## 1. Resumo das Decisões

| Dimensão | Decisão Fechada |
| :--- | :--- |
| **Nome do Projeto** | **NossaGrana** |
| **Modelo de Contas** | **Multi-Workspace (estilo AWS Account ID):** cada workspace tem um `workspace_id` isolado com seus próprios membros, contas, transações, orçamentos e chaves de integração |
| **Uso Inicial** | Casal / Família dentro do mesmo Workspace — painel **100% compartilhado** entre os membros do workspace, pronto para compartilhar o app com amigos/outros casais em workspaces isolados |
| **Plataforma** | **Web responsivo + PWA** (PC + instalável no celular sem loja) |
| **Visual** | Limpo e moderno (estilo Nubank/Linear, *dark/light mode*) |
| **Escopo v1 (MVP)** | Contas correntes/Pix + Cartões de crédito (faturas e parcelas futuras) + Orçamento mensal por categoria + Categorização automática com IA *(Investimentos fica para v2)* |
| **Cartão Parcelado** | **Regime de caixa / fatura** (ex.: R$ 1.200 em 12x entra como R$ 100/mês + previsão das próximas faturas) |
| **Entrada de Dados** | Camada plugável começando com **Meu Pluggy (Open Finance)** configurado **por Workspace** + fallback **OFX/CSV** + lançamento manual para exceções (ex.: dinheiro vivo) |
| **Stack & Infra (R$ 0)** | **Next.js (App Router, TypeScript)** + **Tailwind CSS + shadcn/ui** + **PostgreSQL (Neon)** + **Drizzle ORM** + **Better Auth** (com *allowlist*/convites) + **Vercel** |
| **IA** | **Google Gemini API** direto (`@google/genai`) focado em categorização automática e aprendizado contínuo |

---

## 2. Arquitetura do Sistema

```mermaid
flowchart LR
    subgraph Client["Cliente (PWA - Celular e PC)"]
        UI["Next.js App Router + Tailwind"]
    end

    subgraph Server["Backend (Next.js Server Actions / API Routes na Vercel)"]
        Auth["Better Auth + Contexto de Workspace"]
        SyncEngine["Motor de Sync e Conciliação"]
        CatEngine["Motor de Categorização (Regras -> Gemini)"]
        Adapter["Interface BankSyncProvider"]
    end

    subgraph Providers["Fontes de Dados (Plugáveis por Workspace)"]
        Pluggy["Meu Pluggy API (Open Finance)"]
        OFX["Importador OFX / CSV"]
        Mock["Mock / Sandbox Local"]
    end

    subgraph Storage["Persistência & IA"]
        Neon[("PostgreSQL (Neon)")]
        Gemini["Google Gemini API"]
    end

    UI --> Auth
    UI --> SyncEngine
    SyncEngine --> Adapter
    Adapter --> Pluggy
    Adapter --> OFX
    Adapter --> Mock
    SyncEngine --> CatEngine
    CatEngine --> Gemini
    SyncEngine --> Neon
    CatEngine --> Neon
    Auth --> Neon
```

### Segurança & Isolamento Multi-Workspace
* **Isolamento estrito por `workspace_id`:** todas as consultas e mutações no backend validam que o usuário autenticado pertence ao `workspace_id` ativo via `workspace_members`.
* **Chaves por Workspace criptografadas:** cada workspace pode salvar seu próprio `PLUGGY_CLIENT_ID` / `PLUGGY_CLIENT_SECRET` (e opcionalmente sua própria `GEMINI_API_KEY`) em `workspace_integrations`, criptografados com `AES-256-GCM` usando a `ENCRYPTION_KEY` mestra do servidor.
* **GitHub 100% limpo:** nenhum segredo, senha ou chave de API é versionado. `.gitignore` bloqueia `.env`, `.env.local`, chaves e certificados.
* **Acesso controlado:** `ALLOWED_EMAILS` (e/ou convite por workspace) garante que apenas pessoas autorizadas acessem o ambiente.

---

## 3. Modelagem de Dados (PostgreSQL — Multi-Workspace)

* **users:** usuários autenticados (nome, e-mail).
* **workspaces:** o "Account ID" do ambiente financeiro (`id`, `slug`, `name`, `created_at`).
* **workspace_members:** relação N:N entre `users` e `workspaces` (`workspace_id`, `user_id`, `role`: `owner | member`).
* **workspace_integrations:** credenciais criptografadas (`AES-256-GCM`) de integrações por workspace (`pluggy`, `gemini`).
* **sync_connections:** conexões bancárias ativas do workspace (`workspace_id`, `provider`, `external_item_id`, `institution_name`, `status`, `last_synced_at`).
* **accounts:** contas correntes, poupança, cartões de crédito e dinheiro vivo (`workspace_id`, `owner_user_id`, `closing_day`, `due_day`, `balance_cents`).
* **credit_card_bills:** faturas mensais (`workspace_id`, `account_id`, `billing_month`, `closing_date`, `due_date`, `total_cents`, `status`).
* **transactions:** lançamentos normalizados em centavos (`bigint`), com `workspace_id`, `external_id` único por workspace/provedor, suporte a parcelas (`installment_number` / `installment_total`), `billing_month`, tipo (`expense | income | transfer | bill_payment`) e origem da categorização (`rule | gemini | manual`).
* **categories:** categorias de despesa e receita por `workspace_id`.
* **categorization_rules:** regras determinísticas criadas a partir de correções do usuário por `workspace_id`.
* **budgets:** limites mensais por categoria e `workspace_id`.

---

## 4. Roadmap em Fases

1. **Fase 1 — Fundação Multi-Workspace:** Next.js + TypeScript + Tailwind + shadcn/ui + Drizzle ORM + schema PostgreSQL Multi-Workspace + Better Auth (allowlist + switcher de workspace) + layout responsivo (dark/light).
2. **Fase 2 — Motor Financeiro, Cartões & Dados de Teste:** `BankSyncProvider` com Mock realista + importador OFX/CSV + Dashboard, Extrato, Cartões/Previsão de Faturas e Lançamento manual rápido.
3. **Fase 3 — Orçamentos & IA (Gemini):** Orçamentos mensais + motor de regras + categorização em lote com Gemini API.
4. **Fase 4 — Open Finance Real (Meu Pluggy) & Automação:** tela de Configurações de Integrações por Workspace (criptografadas) + `PluggyProvider` + botão de sync + Vercel Cron Job diário.
5. **Fase 5 — PWA & Deploy:** Manifest/ícones mobile + deploy na Vercel + Neon.
