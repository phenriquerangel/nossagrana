# NossaGrana

App de finanças pessoais e de casal com sincronização automática via Open Finance (**Meu Pluggy**), controle de cartões/parcelas futuras, orçamentos por categoria e categorização inteligente com **Google Gemini**.

## Documentação
- [Arquitetura e Roadmap](docs/architecture.md)

## Segurança de Credenciais
- **Nunca** commite arquivos `.env`, `.env.local` ou chaves de API no GitHub.
- Use `.env.example` como referência e salve suas credenciais reais apenas em `.env.local` (ignorado pelo `.gitignore`) para desenvolvimento local, e nas **Environment Variables** da Vercel para produção.
