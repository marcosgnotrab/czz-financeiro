/* CZZ Financeiro — configuração do backend Supabase.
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
  SUPABASE_URL: 'https://ihetgrqpzsyowhwpeinv.supabase.co',
  SUPABASE_ANON_KEY: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImloZXRncnFwenN5b3dod3BlaW52Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTc2MzAyODAsImV4cCI6MjExMzIwNjI4MH0.0KWe8Ll75WYsdADezCaBvaod9gTrVCT3-026iZHdnGU'
};
