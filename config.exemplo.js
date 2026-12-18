/* CZZ Financeiro — configuração do backend Supabase (EXEMPLO).
 *
 * Como ativar:
 *   1. Copie este arquivo para "config.js" (na mesma pasta).
 *   2. Preencha SUPABASE_URL e SUPABASE_ANON_KEY com os valores do
 *      projeto (Supabase > Settings > API).
 *   3. Publique junto com o app (o config.js entra no push).
 *
 * Segurança: a anon key é a chave PÚBLICA do projeto — ela pode ficar
 * no front porque quem protege os dados é o Row Level Security (RLS)
 * do banco (ver backend/schema.sql). NUNCA coloque aqui a chave
 * service_role: ela ignora o RLS e fica fora do repositório, sempre.
 *
 * Sem config.js (ou com os campos vazios), o app roda em modo LOCAL
 * (localStorage) — modo de desenvolvimento/fallback, sem backend.
 */
window.CZZ_FINANCEIRO_CONFIG = {
  SUPABASE_URL: '',
  SUPABASE_ANON_KEY: ''
};
