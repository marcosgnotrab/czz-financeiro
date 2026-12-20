# CZZ Financeiro

Software de gestão financeira da Concretizze com **03 controles independentes e vinculados** — **Financeiro CZZ**, **Financeiro Marcos Galeno** e **Financeiro Dilma Borges** — por engenharia reversa da planilha "Controle Financeiro - Marcos" (o modelo que já funciona), adaptado às regras da casa e ao padrão do app irmão czz-gestao.

**Hospedagem (decisão do Marcos, 18/12/2026):** front no **GitHub Pages** + dados e logins no **Supabase** (Postgres + Auth + Row Level Security, região São Paulo). Sem o backend configurado, o app roda **100% local** (localStorage) — modo de desenvolvimento/fallback que nunca quebra.

**Endereço do app (GitHub Pages, após a ativação):** https://marcosgnotrab.github.io/czz-financeiro/

Plano completo: `plano-czz-financeiro-20261218.md` (na pasta de arquivos do Marcos; a arquitetura, as fases e o roteiro de ativação estão lá).

## Os 03 controles e os vínculos

- Cada controle é **independente**: contas, categorias, centros de custo, lançamentos, dashboard, resumo e fechamento próprios. Totais de um controle **não vazam** para outro; cadastro de um controle não é aceito em lançamento de outro.
- **Vínculos** amarram lançamentos entre controles (par com o mesmo `vinculoId`, criados, editados e excluídos juntos — sem par órfão):
  - **Reembolso** — despesa de um controle paga com dinheiro de outro: a despesa conta no resumo do dono; o pagador debita a conta dele e ganha o espelho "reembolso a receber" (neutro), pendente até a baixa. A baixa é o dono pagando o pagador — **zera o par sem virar receita em nenhum lado**.
  - **Transferência entre controles** — pró-labore, dividendos, baixa de reembolso, aportes: sai de uma conta e entra na outra, como par de transferências neutras, já quitada.
  - **Empréstimo entre controles** — nasce pendente (quem recebeu deve a quem emprestou) até a baixa. **Nunca é receita.**
- **Encontro de Contas** — tela única com os saldos entre os pares (CZZ×Marcos, CZZ×Dilma, Marcos×Dilma), bruto por direção e líquido, pendentes com baixa e a lista completa de vínculos.

## Usuários e papéis

| Usuário | Papel | Pode |
|---|---|---|
| **Marcos** | Mestre | Tudo, inclusive gerenciar usuários e excluir lançamento já baixado |
| **Dilma** | Mestre | Tudo, inclusive gerenciar usuários e excluir lançamento já baixado |
| **Alia** | CFO | Lançar, editar e organizar (lançamentos, cadastros, vínculos) nos 03 controles |
| **Mia** | CFO | Lançar, editar e organizar (lançamentos, cadastros, vínculos) nos 03 controles |

- **CFO não é mestre:** não gerencia usuários, não altera a senha de um mestre, não exclui controle e — fronteira conservadora adotada — **não exclui lançamento/vínculo já baixado** (só mestre). A regra vale na função de permissão do app, na interface **e no banco** (RLS).
- **Autoria obrigatória:** todo lançamento grava `criadoPor` e, quando editado, `editadoPor` (marcos/dilma/alia/mia) — visível na lista de lançamentos e no CSV. Vínculo nasce com autoria nos dois lados; a baixa também carimba quem baixou.
- **Login local (modo sem backend):** cada usuário define a própria senha no primeiro acesso; ela fica em **hash SHA-256 com sal**, só no navegador. **Nenhuma senha real existe no código.**
- **Login conectado (Supabase):** Marcos e Dilma entram com e-mail/senha do **Supabase Auth**. Alia e Mia têm **usuários Auth próprios** (papel `cfo`) e operam pela **API REST** com credenciais guardadas **só no ambiente de cada agente** — nunca no código nem no repositório; revogar é desativar o usuário no painel. A chave `service_role` **não é usada** neste desenho. Na prática do dia a dia, as agentes também geram o arquivo de backup/importação que é importado no app — o desenho não promete sincronização mágica que não exista.

## O fluxo de trabalho (o de hoje, preservado)

1. Marcos/Dilma só **enviam o fato** (comprovante em foto/PDF, áudio ou texto) — quem classifica, lança e organiza é a agente CFO.
2. O lançamento sai com a **classificação completa** e o **comprovante vinculado** (campo com o link do arquivo no Drive; o arquivo segue arquivado em Gestão Financeira > Comprovantes > ano > mês).
3. **Na dúvida de alocação ou de pagador, a agente pergunta ao mestre antes de lançar** — não presume.
4. **Baixa só com o fato confirmado**; realizado × previsto sempre separados.
5. Reembolso segue o padrão da planilha (Transferência/Reembolso — modelo: caso Pontocontabil), materializado como vínculo entre controles.
6. **Fechamento do mês** por controle: totais realizado × previsto, vencidos, a vencer e vínculos pendentes.
7. Vencidos e a vencer ficam no **radar** (dashboard e fechamento).

**Fonte única na transição:** enquanto o app não for adotado oficialmente, a planilha atual segue como registro oficial do controle pessoal e o espaço Gestão Financeira o da CZZ — nada de dois registros oficiais em paralelo; o app importa/migra quando o Marcos mandar.

## Regras da casa (viraram código e teste)

- Realizado (Pago/Recebido) **sempre separado** de Previsto/Vencido — em todo total.
- **Empréstimo nunca é receita** e **reembolso nunca é receita**: a classificação é única e defensiva — mesmo um lançamento digitado como Entrada em categoria de empréstimo/reembolso é tratado como neutro.
- Valores sempre numéricos; data sempre data (o erro da planilha não se repete).
- Conta da empresa = **Banco Inter Empresas (CZZ)**.

## Backend Supabase

- `backend/schema.sql` — schema completo: tabelas dos 03 controles, `perfis` (usuário/papel), **autoria** (`criado_por`/`editado_por` + gatilho de carimbo), índices, **políticas RLS** materializando a matriz Mestre × CFO (inclusive "excluir baixado, só mestre") e as **estruturas iniciais** dos 03 controles (só cadastros editáveis — nenhum lançamento, nenhum dado real).
- `config.exemplo.js` — copie para `config.js` e preencha `SUPABASE_URL` + `SUPABASE_ANON_KEY`. A anon key é pública por desenho: quem protege os dados é o RLS. **Nunca** coloque a `service_role` em arquivo do front.
- `supabase-client.js` — cliente REST mínimo (Auth + PostgREST), sem biblioteca externa. Sincronização **v1 integral** (upsert completo + delete do que sumiu a cada salvar; download completo ao entrar) — simples e conferível na escala de 2 mestres + 2 agentes; sync incremental é refinamento futuro.
- **Limites do gratuito (Supabase):** banco de 500 MB; projeto **pausa após ~1 semana sem atividade** (reativa com um clique); arquivos não usamos (comprovantes no Drive). Se um dia estourar: os dados são Postgres padrão e o app exporta **JSON/CSV completos a qualquer momento** — saída sempre possível. **Backup exportado periódico continua regra** (no fechamento do mês, cópia no Drive), com ou sem nuvem.
- **Ativação:** o roteiro completo, passo a passo por ator (Marcos no computador, Alia, Dilma, Mia) e com o checklist de aceite está na **seção 9 do plano**.

## Como rodar (local)

Abra `index.html` no navegador (ou sirva a pasta com qualquer servidor estático). Sem `config.js`, roda em modo local. Para o modo conectado, siga o roteiro de ativação do plano.

O indicador de salvamento fica sempre visível. Falhas locais ou de sync exibem um aviso fixo com exportação do estado atual e opção de nova tentativa. A aba **Backup e senha** mostra o uso local estimado e alerta acima de 80%.

Estrutura:

```
index.html          telas: login, seletor de controle, dashboard, lançamentos,
                    encontro de contas, fechamento do mês, cadastros
app.js              toda a lógica (modelo v2, vínculos, permissões, autoria,
                    classificação única, migração v1→v2, fechamento)
supabase-client.js  cliente REST do Supabase (só com config.js preenchido)
config.exemplo.js   modelo do config.js (URL + anon key, sem segredos)
style.css           identidade visual oficial anterior da CZZ
manifest.json       PWA (instalável)
sw.js               service worker (config.js fora do cache, de propósito)
backend/schema.sql  schema + RLS + sementes do Supabase
test/               suítes Node (rodam sem navegador e sem rede)
```

## Testes

```
node test/test-fase-a.js          # 60 verificações — base adaptada + papéis
node test/test-tres-controles.js  # 86 verificações — 03 controles, vínculos, CFO, migração
node test/test-supabase.js        # 69 verificações — schema/RLS/config (estático) + importação remota
node test/test-falha-salvamento.js # falha simulada, banner, indicador e exportação JSON
```

O workflow `.github/workflows/ci.yml` executa todas as suítes em cada push e pull request.

Cobertura em destaque: isolamento de totais entre controles; o **caso real de R$ 219,00** (despesa CZZ paga pelo Marcos → a receber → baixa que zera sem virar receita); pró-labore CZZ→Marcos como transferência vinculada; empréstimo entre controles + baixa; edição sincronizada do par; exclusão do vínculo inteiro; matriz de permissões CFO×Mestre; autoria nos dois lados do vínculo; migração do estado de controle único; export/import preservando vínculos, autoria e comprovante; e a consistência estática entre o SQL e o modelo do app.

**Verificação pós-ativação** (só com o projeto Supabase no ar — roteiro, seção 9 do plano): login real dos mestres; RLS barrando na prática um CFO que tente excluir um baixado; sync de ponta a ponta (lançar no app → linha no banco → API da agente lê); backup exportado a partir do modo conectado.
