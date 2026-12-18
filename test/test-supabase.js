/* Teste estático do backend Supabase — roda SEM o projeto criado.
 *
 * O que dá para provar sem o Supabase no ar (e é o que este teste faz):
 *  - o schema.sql cria as tabelas do modelo de dados do app, com os
 *    mesmos nomes de campos (app.js <-> SQL consistentes);
 *  - o RLS está habilitado em todas as tabelas e as políticas cobrem
 *    a matriz Mestre × CFO (inclusive a exclusão de baixado só mestre);
 *  - os GRANTs de tabela ao papel authenticated estão no schema (a
 *    camada básica dos privilégios: sem eles o login autentica, mas
 *    toda leitura morre com o erro 42501, como no 1º acesso real);
 *  - as estruturas iniciais do SQL são as mesmas do app (03 controles);
 *  - config.exemplo.js não contém segredo nenhum (só placeholders) e
 *    a service_role não aparece em nenhum arquivo do front;
 *  - a função de classificação continua única no app.js.
 *
 * O que NÃO dá para provar aqui (vai para a verificação pós-ativação,
 * com o projeto no ar): login real dos mestres, RLS barrando na
 * prática um CFO tentando excluir baixado, sync de ponta a ponta.
 */
'use strict';
const fs = require('fs');
const path = require('path');
const app = require(path.join(__dirname, '..', 'app.js'));

let failures = 0;
function check(label, cond) {
  console.log((cond ? '  OK  ' : 'FALHA ') + label);
  if (!cond) failures++;
}
function checkEq(label, actual, expected) {
  const ok = actual === expected;
  console.log((ok ? '  OK  ' : 'FALHA ') + label + ' → obtido: ' + actual +
    ' | esperado: ' + expected);
  if (!ok) failures++;
}

const raiz = path.join(__dirname, '..');
const sql = fs.readFileSync(path.join(raiz, 'backend', 'schema.sql'), 'utf8');
const appJs = fs.readFileSync(path.join(raiz, 'app.js'), 'utf8');
const cliente = fs.readFileSync(path.join(raiz, 'supabase-client.js'), 'utf8');
const configEx = fs.readFileSync(path.join(raiz, 'config.exemplo.js'), 'utf8');
const sqlMin = sql.toLowerCase();

console.log('=== Tabelas do modelo de dados existem no SQL ===');
['controles', 'perfis', 'contas', 'categorias', 'centros_custo', 'lancamentos']
  .forEach(t => check('tabela public.' + t,
    sqlMin.includes('create table if not exists public.' + t)));

console.log('=== Campos do lançamento: app.js x SQL batem ===');
const camposAppParaSql = {
  controleId: 'controle_id', data: 'data', tipo: 'tipo',
  descricao: 'descricao', categoriaId: 'categoria_id', contaId: 'conta_id',
  contaDestinoId: 'conta_destino_id', fornecedor: 'fornecedor',
  forma: 'forma', centroCustoId: 'centro_custo_id', recorrente: 'recorrente',
  status: 'status', valor: 'valor', obs: 'obs', comprovante: 'comprovante',
  criadoPor: 'criado_por', editadoPor: 'editado_por',
  vinculoId: 'vinculo_id', vinculoTipo: 'vinculo_tipo',
  vinculoPapel: 'vinculo_papel', vinculoControleId: 'vinculo_controle_id',
  vinculoBaixado: 'vinculo_baixado', vinculoBaixadoEm: 'vinculo_baixado_em',
  baixaVinculoId: 'baixa_vinculo_id'
};
Object.entries(camposAppParaSql).forEach(([appCampo, sqlCol]) => {
  check('app tem ' + appCampo + ' e SQL tem ' + sqlCol,
    appJs.includes(appCampo) && sqlMin.includes(sqlCol));
});

console.log('=== RLS habilitado e matriz Mestre x CFO nas políticas ===');
['controles', 'perfis', 'contas', 'categorias', 'centros_custo', 'lancamentos']
  .forEach(t => check('RLS habilitado em ' + t,
    new RegExp('alter table public\\.' + t + '\\s+enable row level security').test(sqlMin)));
check('função meu_papel existe', sqlMin.includes('function public.meu_papel()'));
check('leitura de lançamentos para mestre e cfo',
  sql.includes("meu_papel() in ('mestre', 'cfo')"));
check('exclusão de baixado: política lanc_excluir existe',
  sqlMin.includes('create policy lanc_excluir'));
check('exclusão de baixado considera vinculo_baixado',
  sqlMin.includes('vinculo_baixado = false'));
check('perfis: escrita só de mestre',
  sql.includes("meu_papel() = 'mestre'"));
/* Policy de INSERT de lançamentos na forma AO VIVO (18/12/2026):
 * autoria (criado_por) é dado de auditoria, NÃO trava de escrita —
 * a condição criado_por = meu_usuario() bloqueava o sync de estado
 * completo entre usuários (42501 ao vivo) e foi removida do projeto;
 * o schema acompanha o banco. A fronteira do CFO segue no DELETE. */
const blocoInserir = (sqlMin.match(
  /create policy lanc_inserir[\s\S]*?\);/) || [''])[0];
const blocoExcluir = (sqlMin.match(
  /create policy lanc_excluir[\s\S]*?\);/) || [''])[0];
check('lanc_inserir exige papel mestre/cfo',
  blocoInserir.includes("meu_papel() in ('mestre', 'cfo')"));
check('lanc_inserir NÃO contém condição de criado_por (autoria é auditoria, não trava)',
  blocoInserir !== '' && !blocoInserir.includes('criado_por'));
check('lanc_excluir mantém a fronteira: mestre livre, CFO barrado no baixado',
  blocoExcluir.includes("meu_papel() = 'mestre'") &&
  blocoExcluir.includes("meu_papel() = 'cfo'") &&
  blocoExcluir.includes('vinculo_baixado = false') &&
  blocoExcluir.includes('baixa_vinculo_id is null'));

console.log('=== GRANTs ao authenticated (camada básica dos privilégios) ===');
check('grant completo em controles',
  sqlMin.includes('grant select, insert, update, delete on public.controles to authenticated;'));
check('grant select/update em perfis',
  sqlMin.includes('grant select, update on public.perfis to authenticated;'));
check('grant completo em contas/categorias/centros_custo/lancamentos',
  sqlMin.includes('grant select, insert, update, delete on public.contas, public.categorias, public.centros_custo, public.lancamentos to authenticated;'));
check('nenhum grant para service_role no schema',
  !/^grant[^;]*service_role/m.test(sqlMin));

console.log('=== Estruturas iniciais do SQL = as do app (03 controles) ===');
const st = app.estadoInicial();
let sementesOk = true;
st.contas.forEach(c => {
  if (!sql.includes("'" + c.nome + "'")) { sementesOk = false; console.log('    falta conta no SQL: ' + c.nome); }
});
st.categorias.forEach(c => {
  if (!sql.includes("'" + c.nome + "'")) { sementesOk = false; console.log('    falta categoria no SQL: ' + c.nome); }
});
st.centrosCusto.forEach(c => {
  if (!sql.includes("'" + c.nome + "'")) { sementesOk = false; console.log('    falta centro no SQL: ' + c.nome); }
});
check('todas as contas/categorias/centros do app estão semeados no SQL', sementesOk);
check('SQL não semeia nenhum lançamento',
  !/insert into public\.lancamentos/i.test(sql));

console.log('=== Sem segredos no front ===');
check('config.exemplo.js só tem placeholders vazios',
  configEx.includes("SUPABASE_URL: ''") && configEx.includes("SUPABASE_ANON_KEY: ''"));
check('service_role não aparece no app.js',
  !appJs.includes('service_role'));
check('service_role não aparece no cliente (só em comentário de aviso)',
  !/service_role['"]?\s*[:=]/.test(cliente));
check('cliente usa a anon key + JWT do usuário (sem chave fixa)',
  cliente.includes('apikey') && cliente.includes('access_token'));

console.log('=== Classificação continua única ===');
const ocorrencias = (appJs.match(/function classificar/g) || []).length;
checkEq('uma só função classificar no app.js', ocorrencias, 1);
check('modo local continua sendo o padrão sem config',
  appJs.includes("var MODO_REMOTO = (typeof window !== 'undefined' && !!window.CZZSupabase);"));

console.log('=== Importação de backup no modo remoto: sessão preservada ===');
/* Bug de 18/12/2026: importar backup logado no Supabase derrubava a
 * sessão (o handler exigia senha local, que no remoto não existe —
 * quem autentica é o Supabase Auth) e o sync agendado por debounce
 * era cancelado pelo login seguinte, que baixava o estado antigo do
 * banco por cima: a importação não chegava ao banco, sem erro
 * visível. A decisão da sessão pós-importação virou função pura. */
const impSemSenha = app.importarEstado(app.exportarJSON(app.estadoInicial()));
const stComSenha = app.estadoInicial();
stComSenha.usuarios.forEach(u => {
  if (u.id === 'marcos') { u.sal = 'sal-teste'; u.hash = 'hash-teste'; }
});
const impComSenha = app.importarEstado(app.exportarJSON(stComSenha));
checkEq('remoto logado: sessão do CFO preservada mesmo sem senha local no backup',
  app.sessaoPosImportacao(true, true, 'alia', impSemSenha), 'alia');
checkEq('remoto logado: sessão do mestre também preservada',
  app.sessaoPosImportacao(true, true, 'marcos', impSemSenha), 'marcos');
checkEq('remoto sem sessão remota ativa: nenhuma sessão',
  app.sessaoPosImportacao(true, false, 'alia', impSemSenha), null);
checkEq('remoto logado sem sessão anterior: nenhuma sessão',
  app.sessaoPosImportacao(true, true, null, impSemSenha), null);
checkEq('remoto logado: usuário fora do estado importado não ganha sessão',
  app.sessaoPosImportacao(true, true, 'fantasma', impSemSenha), null);
checkEq('local: sessão preservada quando o usuário tem senha no backup',
  app.sessaoPosImportacao(false, false, 'marcos', impComSenha), 'marcos');
checkEq('local: sessão cai quando o usuário não tem senha no backup',
  app.sessaoPosImportacao(false, false, 'marcos', impSemSenha), null);
checkEq('local sem sessão anterior: nenhuma sessão',
  app.sessaoPosImportacao(false, false, null, impComSenha), null);
check('funções da correção exportadas para teste',
  typeof app.sessaoPosImportacao === 'function' &&
  typeof app.sincronizarEstadoAgora === 'function');

console.log('=== Fiação da importação no app.js (regressão) ===');
check('handler decide a sessão pela função pura',
  appJs.includes('S.sessao = sessaoPosImportacao('));
check('expressão antiga do bug não existe mais no handler',
  !appJs.includes('sessaoAntiga && usuarioTemSenha(S, sessaoAntiga)'));
check('importação remota sincroniza na hora, aguardando o envio',
  appJs.includes('await sincronizarEstadoAgora(S)'));
check('sync imediato existe e cancela o debounce pendente',
  appJs.includes('async function sincronizarEstadoAgora') &&
  appJs.includes('syncTimer = null'));

console.log('');
if (failures) {
  console.log('RESULTADO: ' + failures + ' FALHA(S)');
  process.exit(1);
}
console.log('RESULTADO: Supabase (estático) — todos os testes passaram.');
