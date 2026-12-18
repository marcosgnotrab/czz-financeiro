-- =====================================================================
-- CZZ Financeiro — schema do backend (Supabase / Postgres)
--
-- Hospedagem decidida pelo Marcos (18/12/2026): front no GitHub Pages,
-- dados e logins no Supabase (plano gratuito, região sa-east-1 / São
-- Paulo). Este arquivo é rodado UMA vez no SQL Editor do projeto.
--
-- O que ele cria:
--   1. Tabelas dos 03 controles (CZZ, Marcos Galeno, Dilma Borges):
--      controles, contas, categorias, centros_custo, lancamentos —
--      os mesmos nomes/campos do modelo de dados do app (app.js).
--   2. Tabela perfis: liga o usuário do Supabase Auth ao usuário do
--      app (marcos/dilma/alia/mia) e ao papel (mestre/cfo).
--   3. Row Level Security (RLS) materializando a matriz de permissões
--      Mestre × CFO NO BANCO (não só na tela):
--        - leitura/escrita de lançamentos e cadastros: mestre e CFO;
--        - excluir lançamento/vínculo JÁ BAIXADO: só mestre;
--        - mexer em perfis (papéis): só mestre; criar/apagar usuários
--          é só no painel do Supabase (nenhuma política libera isso).
--   4. Estruturas iniciais dos 03 controles (só cadastros editáveis,
--      NENHUM lançamento, NENHUM dado real).
--
-- As agentes (Alia e Mia) acessam pela API com usuários Auth próprios
-- de papel CFO — credenciais revogáveis (basta desativar o usuário no
-- painel), nunca embutidas no código nem no repositório. A chave
-- service_role NÃO é usada por ninguém neste desenho.
-- =====================================================================

-- ---------- 1. Controles (fixos) ----------
create table if not exists public.controles (
  id    text primary key,               -- 'czz' | 'marcos' | 'dilma'
  nome  text not null,
  ativa boolean not null default true
);

insert into public.controles (id, nome) values
  ('czz',    'Financeiro CZZ'),
  ('marcos', 'Financeiro Marcos Galeno'),
  ('dilma',  'Financeiro Dilma Borges')
on conflict (id) do nothing;

-- ---------- 2. Perfis (Auth → usuário do app + papel) ----------
create table if not exists public.perfis (
  auth_user_id uuid primary key references auth.users (id) on delete cascade,
  usuario_id   text not null unique,    -- 'marcos' | 'dilma' | 'alia' | 'mia'
  nome         text not null,
  papel        text not null check (papel in ('mestre', 'cfo'))
);

-- Papel de quem está chamando a API (null = sem perfil/sem acesso).
create or replace function public.meu_papel()
returns text
language sql
stable
security definer
set search_path = public
as $$
  select papel from public.perfis where auth_user_id = auth.uid()
$$;

create or replace function public.meu_usuario()
returns text
language sql
stable
security definer
set search_path = public
as $$
  select usuario_id from public.perfis where auth_user_id = auth.uid()
$$;

-- ---------- 3. Cadastros por controle ----------
create table if not exists public.contas (
  id            text primary key,
  controle_id   text not null references public.controles (id),
  nome          text not null,
  saldo_inicial numeric(14, 2) not null default 0,
  ativa         boolean not null default true
);

create table if not exists public.categorias (
  id          text primary key,
  controle_id text not null references public.controles (id),
  nome        text not null,
  natureza    text not null check (natureza in ('receita', 'despesa', 'neutra')),
  ativa       boolean not null default true
);

create table if not exists public.centros_custo (
  id          text primary key,
  controle_id text not null references public.controles (id),
  nome        text not null,
  ativa       boolean not null default true
);

-- ---------- 4. Lançamentos (com vínculos e autoria) ----------
create table if not exists public.lancamentos (
  id                text primary key,
  controle_id       text not null references public.controles (id),
  data              date not null,
  tipo              text not null check (tipo in ('entrada', 'saida', 'transferencia')),
  descricao         text not null,
  categoria_id      text not null references public.categorias (id),
  conta_id          text not null references public.contas (id),
  conta_destino_id  text references public.contas (id),
  fornecedor        text not null default '',
  forma             text not null default 'Outro',
  centro_custo_id   text not null references public.centros_custo (id),
  recorrente        boolean not null default false,
  status            text not null check (status in ('pago', 'recebido', 'previsto', 'cancelado')),
  valor             numeric(14, 2) not null check (valor > 0),
  obs               text not null default '',
  comprovante       text not null default '',   -- link do comprovante (Drive)
  -- autoria (trilha de auditoria): marcos | dilma | alia | mia
  criado_por        text,
  editado_por       text,
  -- vínculo entre controles (par com o mesmo vinculo_id)
  vinculo_id          text,
  vinculo_tipo        text check (vinculo_tipo in ('reembolso', 'transferencia', 'emprestimo')),
  vinculo_papel       text check (vinculo_papel in ('origem', 'espelho')),
  vinculo_controle_id text references public.controles (id),
  vinculo_baixado     boolean not null default false,
  vinculo_baixado_em  date,
  baixa_vinculo_id    text,                      -- este lançamento é a baixa de qual vínculo
  criado_em         timestamptz not null default now(),
  atualizado_em     timestamptz not null default now()
);

create index if not exists idx_lanc_controle_data on public.lancamentos (controle_id, data);
create index if not exists idx_lanc_vinculo on public.lancamentos (vinculo_id);
create index if not exists idx_lanc_conta on public.lancamentos (conta_id);
create index if not exists idx_contas_controle on public.contas (controle_id);
create index if not exists idx_categorias_controle on public.categorias (controle_id);
create index if not exists idx_centros_controle on public.centros_custo (controle_id);

-- Carimbo de autoria da edição: quem está logado vira editado_por.
create or replace function public.carimbar_edicao()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  new.atualizado_em := now();
  new.editado_por := coalesce(new.editado_por, public.meu_usuario());
  return new;
end;
$$;

drop trigger if exists trg_lanc_edicao on public.lancamentos;
create trigger trg_lanc_edicao
  before update on public.lancamentos
  for each row execute function public.carimbar_edicao();

-- =====================================================================
-- 5. Row Level Security — a matriz Mestre × CFO no banco
-- =====================================================================
alter table public.controles     enable row level security;
alter table public.perfis        enable row level security;
alter table public.contas        enable row level security;
alter table public.categorias    enable row level security;
alter table public.centros_custo enable row level security;
alter table public.lancamentos   enable row level security;

-- Controles: leitura para quem tem perfil; escrita só mestre.
drop policy if exists controles_leitura on public.controles;
create policy controles_leitura on public.controles
  for select using (public.meu_papel() is not null);
drop policy if exists controles_escrita on public.controles;
create policy controles_escrita on public.controles
  for all using (public.meu_papel() = 'mestre')
  with check (public.meu_papel() = 'mestre');

-- Perfis: cada um lê o próprio; mestre lê todos; só mestre altera.
-- (Criar/apagar usuário é no painel Auth — nenhuma política libera.)
drop policy if exists perfis_leitura on public.perfis;
create policy perfis_leitura on public.perfis
  for select using (auth.uid() = auth_user_id or public.meu_papel() = 'mestre');
drop policy if exists perfis_escrita on public.perfis;
create policy perfis_escrita on public.perfis
  for update using (public.meu_papel() = 'mestre')
  with check (public.meu_papel() = 'mestre');

-- Cadastros (contas/categorias/centros): mestre e CFO leem e organizam.
do $$
declare t text;
begin
  foreach t in array array['contas', 'categorias', 'centros_custo'] loop
    execute format('drop policy if exists %I on public.%I', t || '_leitura', t);
    execute format(
      'create policy %I on public.%I for select using (public.meu_papel() in (''mestre'', ''cfo''))',
      t || '_leitura', t);
    execute format('drop policy if exists %I on public.%I', t || '_inserir', t);
    execute format(
      'create policy %I on public.%I for insert with check (public.meu_papel() in (''mestre'', ''cfo''))',
      t || '_inserir', t);
    execute format('drop policy if exists %I on public.%I', t || '_alterar', t);
    execute format(
      'create policy %I on public.%I for update using (public.meu_papel() in (''mestre'', ''cfo'')) with check (public.meu_papel() in (''mestre'', ''cfo''))',
      t || '_alterar', t);
    execute format('drop policy if exists %I on public.%I', t || '_excluir', t);
    execute format(
      'create policy %I on public.%I for delete using (public.meu_papel() in (''mestre'', ''cfo''))',
      t || '_excluir', t);
  end loop;
end;
$$;

-- Lançamentos: mestre e CFO leem, lançam e editam.
drop policy if exists lanc_leitura on public.lancamentos;
create policy lanc_leitura on public.lancamentos
  for select using (public.meu_papel() in ('mestre', 'cfo'));
drop policy if exists lanc_inserir on public.lancamentos;
-- Inserir NÃO trava por autoria: criado_por/editado_por são dados de
-- AUDITORIA (quem lançou/editou), não trava de escrita. O sync do app
-- é de estado completo — ao salvar, cada usuário regravar linhas de
-- autoria dos outros (ex.: a Alia importa a migração e o Marcos abre
-- o app); exigir criado_por = quem grava derrubava essa sincronização
-- cruzada com 42501 (visto ao vivo em 18/12/2026, no print do Marcos,
-- e corrigido no projeto no mesmo dia — esta é a forma ao vivo). A
-- fronteira do CFO continua onde sempre esteve: na policy de DELETE
-- abaixo (CFO não exclui o que está baixado).
create policy lanc_inserir on public.lancamentos
  for insert with check (public.meu_papel() in ('mestre', 'cfo'));
drop policy if exists lanc_alterar on public.lancamentos;
create policy lanc_alterar on public.lancamentos
  for update using (public.meu_papel() in ('mestre', 'cfo'))
  with check (public.meu_papel() in ('mestre', 'cfo'));

-- Excluir lançamento: mestre exclui qualquer um; CFO só exclui o que
-- NÃO está baixado (nem baixado ele mesmo, nem baixa de outro vínculo,
-- nem par de vínculo já baixado) — a fronteira conservadora, no banco.
drop policy if exists lanc_excluir on public.lancamentos;
create policy lanc_excluir on public.lancamentos
  for delete using (
    public.meu_papel() = 'mestre'
    or (
      public.meu_papel() = 'cfo'
      and vinculo_baixado = false
      and baixa_vinculo_id is null
      and (
        vinculo_id is null
        or not exists (
          select 1 from public.lancamentos par
          where par.vinculo_id = public.lancamentos.vinculo_id
            and par.vinculo_baixado = true
        )
      )
    )
  );

-- ---------- GRANTs ao papel authenticated (a camada básica) ----------
-- O RLS acima é a camada FINA: decide, linha a linha, o que cada papel
-- (mestre/cfo) pode ver e alterar. Mas antes do RLS o Postgres exige a
-- camada BÁSICA: o GRANT de privilégio de tabela para o papel que chama
-- a API. Sem estes GRANTs, o usuário até autentica no Supabase Auth,
-- mas qualquer leitura morre com "permission denied for table ..."
-- (erro 42501) — foi o que aconteceu no primeiro login real do app,
-- porque o projeto foi criado SEM a opção "Grant API access to new
-- tables automatically" do painel. Com os GRANTs abaixo, a porta da
-- tabela abre para quem está logado (papel 'authenticated') e quem
-- barra o que não pode continua sendo o RLS. Nada aqui libera a
-- service_role, que segue fora deste desenho.
grant select, insert, update, delete on public.controles to authenticated;
grant select, update on public.perfis to authenticated;
grant select, insert, update, delete on public.contas, public.categorias, public.centros_custo, public.lancamentos to authenticated;

-- =====================================================================
-- 6. Estruturas iniciais (só cadastros; ids fixos e legíveis)
-- =====================================================================
insert into public.contas (id, controle_id, nome, saldo_inicial) values
  ('czz-conta-inter',       'czz',    'Banco Inter Empresas (CZZ)', 0),
  ('czz-conta-caixa',       'czz',    'Caixa', 0),
  ('marcos-conta-picpay',   'marcos', 'PicPay', 0),
  ('marcos-conta-corrente', 'marcos', 'Conta corrente', 0),
  ('marcos-conta-cartao',   'marcos', 'Cartão de crédito', 0),
  ('marcos-conta-dinheiro', 'marcos', 'Dinheiro', 0),
  ('dilma-conta-corrente',  'dilma',  'Conta corrente', 0),
  ('dilma-conta-cartao',    'dilma',  'Cartão de crédito', 0),
  ('dilma-conta-dinheiro',  'dilma',  'Dinheiro', 0)
on conflict (id) do nothing;

insert into public.categorias (id, controle_id, nome, natureza) values
  -- CZZ
  ('czz-cat-receitas-servicos', 'czz', 'Receitas de Serviços', 'receita'),
  ('czz-cat-outras-entradas',   'czz', 'Outras entradas', 'receita'),
  ('czz-cat-servicos-assin',    'czz', 'Serviços e Assinaturas', 'despesa'),
  ('czz-cat-contabilidade',     'czz', 'Contabilidade', 'despesa'),
  ('czz-cat-impostos',          'czz', 'Impostos e Taxas', 'despesa'),
  ('czz-cat-prolabore',         'czz', 'Pró-labore', 'despesa'),
  ('czz-cat-dividendos',        'czz', 'Dividendos', 'despesa'),
  ('czz-cat-tarifas',           'czz', 'Tarifas e custos bancários', 'despesa'),
  ('czz-cat-outras-saidas',     'czz', 'Outras saídas', 'despesa'),
  ('czz-cat-reembolsos',        'czz', 'Reembolsos', 'neutra'),
  ('czz-cat-emprestimos',       'czz', 'Empréstimos e financiamentos', 'neutra'),
  ('czz-cat-transferencias',    'czz', 'Transferências entre contas', 'neutra'),
  -- Marcos Galeno (pessoal)
  ('marcos-cat-salario',        'marcos', 'Salário e Pró-labore', 'receita'),
  ('marcos-cat-servicos',       'marcos', 'Receitas de serviços', 'receita'),
  ('marcos-cat-outras-entradas','marcos', 'Outras entradas', 'receita'),
  ('marcos-cat-moradia',        'marcos', 'Moradia', 'despesa'),
  ('marcos-cat-alimentacao',    'marcos', 'Alimentação', 'despesa'),
  ('marcos-cat-transporte',     'marcos', 'Transporte', 'despesa'),
  ('marcos-cat-saude',          'marcos', 'Saúde', 'despesa'),
  ('marcos-cat-familia',        'marcos', 'Família', 'despesa'),
  ('marcos-cat-lazer',          'marcos', 'Lazer', 'despesa'),
  ('marcos-cat-assinaturas',    'marcos', 'Assinaturas e serviços', 'despesa'),
  ('marcos-cat-compras',        'marcos', 'Compras', 'despesa'),
  ('marcos-cat-impostos',       'marcos', 'Impostos e taxas pessoais', 'despesa'),
  ('marcos-cat-outras-saidas',  'marcos', 'Outras saídas', 'despesa'),
  ('marcos-cat-reembolsos',     'marcos', 'Reembolsos', 'neutra'),
  ('marcos-cat-emprestimos',    'marcos', 'Empréstimos e financiamentos', 'neutra'),
  ('marcos-cat-transferencias', 'marcos', 'Transferências entre contas', 'neutra'),
  -- Dilma Borges (pessoal)
  ('dilma-cat-salario',         'dilma', 'Salário e Pró-labore', 'receita'),
  ('dilma-cat-servicos',        'dilma', 'Receitas de serviços', 'receita'),
  ('dilma-cat-outras-entradas', 'dilma', 'Outras entradas', 'receita'),
  ('dilma-cat-moradia',         'dilma', 'Moradia', 'despesa'),
  ('dilma-cat-alimentacao',     'dilma', 'Alimentação', 'despesa'),
  ('dilma-cat-transporte',      'dilma', 'Transporte', 'despesa'),
  ('dilma-cat-saude',           'dilma', 'Saúde', 'despesa'),
  ('dilma-cat-familia',         'dilma', 'Família', 'despesa'),
  ('dilma-cat-lazer',           'dilma', 'Lazer', 'despesa'),
  ('dilma-cat-assinaturas',     'dilma', 'Assinaturas e serviços', 'despesa'),
  ('dilma-cat-compras',         'dilma', 'Compras', 'despesa'),
  ('dilma-cat-impostos',        'dilma', 'Impostos e taxas pessoais', 'despesa'),
  ('dilma-cat-outras-saidas',   'dilma', 'Outras saídas', 'despesa'),
  ('dilma-cat-reembolsos',      'dilma', 'Reembolsos', 'neutra'),
  ('dilma-cat-emprestimos',     'dilma', 'Empréstimos e financiamentos', 'neutra'),
  ('dilma-cat-transferencias',  'dilma', 'Transferências entre contas', 'neutra')
on conflict (id) do nothing;

insert into public.centros_custo (id, controle_id, nome) values
  ('czz-cc-geral',        'czz',    'Geral'),
  ('czz-cc-administrativo','czz',   'Administrativo'),
  ('czz-cc-fiscal',       'czz',    'Fiscal e Contábil'),
  ('czz-cc-projetos',     'czz',    'Projetos e Obras'),
  ('czz-cc-comercial',    'czz',    'Comercial e Marca'),
  ('marcos-cc-pessoal',   'marcos', 'Pessoal'),
  ('marcos-cc-familia',   'marcos', 'Família'),
  ('marcos-cc-casa',      'marcos', 'Casa'),
  ('marcos-cc-trabalho',  'marcos', 'Trabalho'),
  ('dilma-cc-pessoal',    'dilma',  'Pessoal'),
  ('dilma-cc-familia',    'dilma',  'Família'),
  ('dilma-cc-casa',       'dilma',  'Casa'),
  ('dilma-cc-trabalho',   'dilma',  'Trabalho')
on conflict (id) do nothing;

-- =====================================================================
-- 7. Perfis dos usuários (rodar DEPOIS de criar os usuários no
--    painel Authentication > Users e copiar os UUIDs de cada um)
-- =====================================================================
-- insert into public.perfis (auth_user_id, usuario_id, nome, papel) values
--   ('<uuid-do-marcos>', 'marcos', 'Marcos Oliveira', 'mestre'),
--   ('<uuid-da-dilma>',  'dilma',  'Dilma Borges Oliveira', 'mestre'),
--   ('<uuid-da-alia>',   'alia',   'Alia (CFO)', 'cfo'),
--   ('<uuid-da-mia>',    'mia',    'Mia (CFO)', 'cfo')
-- on conflict (auth_user_id) do update
--   set usuario_id = excluded.usuario_id, nome = excluded.nome,
--       papel = excluded.papel;
