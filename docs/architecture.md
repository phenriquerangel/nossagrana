# Plano de Arquitetura — NossaGrana

Documento de referência com todas as decisões fechadas em conjunto para o desenvolvimento do **NossaGrana**.

---

## 1. Resumo das Decisões

| Dimensão | Decisão Fechada |
| :--- | :--- |
| **Nome do Projeto** | **NossaGrana** |
| **Público** | Casal / Família — painel **100% compartilhado** (login individual, mesma visão consolidada) |
| **Plataforma** | **Web responsivo + PWA** (PC + instalável no celular sem loja) |
| **Visual** | Limpo e moderno (estilo Nubank/Linear, *dark/light mode*) |
| **Escopo v1 (MVP)** | Contas correntes/Pix + Cartões de crédito (faturas e parcelas futuras) + Orçamento mensal por categoria + Categorização automática com IA *(Investimentos fica para v2)* |
| **Cartão Parcelado** | **Regime de caixa / fatura** (ex.: R$ 1.200 em 12x entra como R$ 100/mês + previsão das próximas faturas) |
| **Entrada de Dados** | Camada plugável começando com **Meu Pluggy (Open Finance)** + fallback **OFX/CSV** + ajuste/lançamento manual só para exceções (ex.: dinheiro vivo) |
| **Stack & Infra (R$ 0)** | **Next.js (App Router, TypeScript)** + **Tailwind CSS + shadcn/ui** + **PostgreSQL (Neon)** + **Drizzle ORM** + **Better Auth** (com *allowlist* de e-mails) + **Vercel** |
| **IA** | **Google Gemini API** direto (`@google/genai`) focado em categorização automática e aprendizado contínuo |

---

## 2. Arquitetura do Sistema

```mermaid
flowchart LR
    subgraph Client["Cliente (PWA - Celular e PC)"]
        UI["Next.js App Router + Tailwind"]
    end

    subgraph Server["Backend (Next.js Server Actions / API Routes na Vercel)"]
        Auth["Better Auth + Allowlist de E-mails"]
        SyncEngine["Motor de Sync e Conciliação"]
        CatEngine["Motor de Categorização (Regras -> Gemini)"]
        Adapter["Interface BankSyncProvider"]
    end

    subgraph Providers["Fontes de Dados (Plugáveis)"]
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

### Segurança de Credenciais
* **GitHub 100% limpo:** nenhum segredo, senha ou chave de API é versionado. `.gitignore` bloqueia `.env`, `.env.local`, chaves e certificados.
* **Desenvolvimento local:** credenciais ficam exclusivamente em `.env.local` na máquina local.
* **Produção:** credenciais ficam salvas e criptografadas nas **Environment Variables** da Vercel.
* **Allowlist fechada:** somente os e-mails em `ALLOWED_EMAILS` conseguem acessar o app.

---

## 3. Modelagem de Dados (PostgreSQL)

* **users:** membros do casal.
* **sync_connections:** conexões com provedores (`pluggy`, `ofx`, `manual`), status e última sincronização.
* **accounts:** contas correntes, poupança, cartões de crédito e dinheiro vivo (com `closing_day` e `due_day`).
* **credit_card_bills:** faturas mensais (`YYYY-MM`), datas de fechamento/vencimento e total.
* **transactions:** lançamentos normalizados em centavos (`bigint`), com `external_id` único para deduplicação, suporte a parcelas (`installment_number` / `installment_total`), `billing_month`, tipo (`expense`, `income`, `transfer`, `bill_payment`) e origem da categorização (`rule`, `gemini`, `manual`).
* **categories:** categorias de despesa e receita.
* **categorization_rules:** regras determinísticas criadas a partir de correções do usuário.
* **budgets:** limites mensais por categoria.

---

## 4. Roadmap em Fases

1. **Fase 1 — Fundação & Estrutura:** Next.js + TypeScript + Tailwind + shadcn/ui + Drizzle ORM + schema PostgreSQL + Better Auth (allowlist) + layout responsivo (dark/light).
2. **Fase 2 — Motor Financeiro, Cartões & Dados de Teste:** `BankSyncProvider` com Mock realista + importador OFX/CSV + Dashboard, Extrato, Cartões/Previsão de Faturas e Lançamento manual rápido.
3. **Fase 3 — Orçamentos & IA (Gemini):** Orçamentos mensais + motor de regras + categorização em lote com Gemini API.
4. **Fase 4 — Open Finance Real (Meu Pluggy) & Automação:** `PluggyProvider` + botão de sync + Cron Job diário na Vercel.
5. **Fase 5 — PWA & Deploy:** Manifest/ícones mobile + deploy na Vercel + Neon.
