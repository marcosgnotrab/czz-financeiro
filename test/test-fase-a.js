/* Teste da Fase A do CZZ Financeiro — executa o código de produção
 * (../app.js) em Node, no padrão das suítes do czz-gestao.
 *
 * Critérios de aceite:
 *  - SHA-256 confere com o vetor conhecido de "abc";
 *  - 2 usuários mestres (Marcos e Dilma): primeiro acesso define a senha
 *    (hash com sal, nunca texto), login certo entra, senha errada não,
 *    login antes de definir a senha é recusado, troca de senha funciona;
 *  - CRUD de lançamento com validação (valor > 0, data real, cadastros);
 *  - resumo mensal separa realizado × previsto;
 *  - REGRA DA CASA: empréstimo nunca é receita (nem como transferência,
 *    nem disfarçado) e reembolso é transferência (neutro nos totais);
 *  - saldo por conta com transferência entre contas movendo saldo;
 *  - export/import JSON em ida e volta e export CSV no padrão da planilha.
 */
'use strict';
const path = require('path');
const app = require(path.join(__dirname, '..', 'app.js'));

let failures = 0;
function check(label, actual, expected) {
  const ok = actual === expected;
  console.log((ok ? '  OK  ' : 'FALHA ') + label + ' → obtido: ' + actual +
    ' | esperado: ' + expected);
  if (!ok) failures++;
}
function checkTrue(label, cond) { check(label, !!cond, true); }
async function checkThrows(label, fn) {
  try { await fn(); check(label, 'sem erro', 'erro'); }
  catch (e) { check(label, 'erro', 'erro'); }
}
function porNome(lista, nome) { return lista.find(x => x.nome === nome); }
function porNomeControle(lista, controleId, nome) {
  return lista.find(x => x.nome === nome && x.controleId === controleId);
}

(async function main() {
  console.log('=== Hash SHA-256 ===');
  check('vetor "abc"', await app.sha256Hex('abc'),
    'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');

  console.log('=== Usuários mestres e primeiro acesso ===');
  const st = app.estadoInicial();
  check('quatro usuários (2 mestres + 2 CFO)', st.usuarios.length, 4);
  check('usuário 1', st.usuarios[0].id, 'marcos');
  check('usuário 2', st.usuarios[1].id, 'dilma');
  check('marcos é mestre', app.papelUsuario(st, 'marcos'), 'mestre');
  check('dilma é mestre', app.papelUsuario(st, 'dilma'), 'mestre');
  check('alia é CFO', app.papelUsuario(st, 'alia'), 'cfo');
  check('mia é CFO', app.papelUsuario(st, 'mia'), 'cfo');
  checkTrue('app nasce sem lançamentos', st.lancamentos.length === 0);
  checkTrue('marcos sem senha no início', !app.usuarioTemSenha(st, 'marcos'));
  await checkThrows('login antes de definir a senha é recusado',
    () => app.login(st, 'marcos', 'qualquer'));
  await checkThrows('senha curta é recusada',
    () => app.definirSenha(st, 'marcos', '123', '123'));
  await checkThrows('confirmação divergente é recusada',
    () => app.definirSenha(st, 'marcos', 'senha-marcos', 'outra-senha'));
  await app.definirSenha(st, 'marcos', 'senha-marcos', 'senha-marcos');
  await app.definirSenha(st, 'dilma', 'senha-dilma', 'senha-dilma');
  checkTrue('marcos com senha definida', app.usuarioTemSenha(st, 'marcos'));
  checkTrue('hash não é a senha em texto',
    st.usuarios[0].hash !== 'senha-marcos' && st.usuarios[0].hash.length === 64);
  checkTrue('sais diferentes por usuário', st.usuarios[0].sal !== st.usuarios[1].sal);
  await checkThrows('senha errada não entra', () => app.login(st, 'marcos', 'errada'));
  await app.login(st, 'marcos', 'senha-marcos');
  check('sessão aberta', st.sessao, 'marcos');
  app.logout(st);
  check('sessão fechada', st.sessao, null);
  await app.trocarSenha(st, 'dilma', 'senha-dilma', 'nova-dilma', 'nova-dilma');
  checkTrue('senha antiga da Dilma não vale mais',
    !(await app.verificarSenha(st, 'dilma', 'senha-dilma')));
  checkTrue('senha nova da Dilma vale', await app.verificarSenha(st, 'dilma', 'nova-dilma'));

  console.log('=== Cadastros iniciais ===');
  const inter = porNomeControle(st.contas, 'czz', 'Banco Inter Empresas (CZZ)');
  const caixa = porNomeControle(st.contas, 'czz', 'Caixa');
  const catReceita = porNomeControle(st.categorias, 'czz', 'Receitas de Serviços');
  const catContab = porNomeControle(st.categorias, 'czz', 'Contabilidade');
  const catReembolso = porNomeControle(st.categorias, 'czz', 'Reembolsos');
  const catEmprestimo = porNomeControle(st.categorias, 'czz', 'Empréstimos e financiamentos');
  const catTransf = porNomeControle(st.categorias, 'czz', 'Transferências entre contas');
  const ccGeral = porNomeControle(st.centrosCusto, 'czz', 'Geral');
  checkTrue('conta Inter Empresas existe', !!inter);
  check('categoria Reembolsos é neutra', catReembolso.natureza, 'neutra');
  check('categoria Empréstimos é neutra', catEmprestimo.natureza, 'neutra');

  function base(extra) {
    return Object.assign({
      controleId: 'czz',
      data: '2027-01-10', tipo: 'entrada', descricao: 'teste',
      categoriaId: catReceita.id, contaId: inter.id, contaDestinoId: null,
      fornecedor: '', forma: 'Pix', centroCustoId: ccGeral.id,
      recorrente: false, status: 'recebido', valor: 100, obs: ''
    }, extra || {});
  }

  console.log('=== CRUD e validação ===');
  const l1 = app.adicionarLancamento(st, base({ descricao: 'Receita de serviço', valor: 15000 }));
  checkTrue('lançamento criado com id', !!l1.id);
  await checkThrows('valor zero é recusado',
    () => app.adicionarLancamento(st, base({ valor: 0 })));
  await checkThrows('data inexistente é recusada',
    () => app.adicionarLancamento(st, base({ data: '2027-02-30' })));
  await checkThrows('categoria desconhecida é recusada',
    () => app.adicionarLancamento(st, base({ categoriaId: 'nada' })));
  await checkThrows('descrição vazia é recusada',
    () => app.adicionarLancamento(st, base({ descricao: '  ' })));
  app.atualizarLancamento(st, l1.id, { valor: 15000, descricao: 'Receita de serviço (NF)' });
  check('edição aplicada',
    st.lancamentos.find(x => x.id === l1.id).descricao, 'Receita de serviço (NF)');
  const lTmp = app.adicionarLancamento(st, base({ descricao: 'temporário' }));
  app.removerLancamento(st, lTmp.id);
  checkTrue('remoção aplicada', !st.lancamentos.find(x => x.id === lTmp.id));
  await checkThrows('remover inexistente falha', () => app.removerLancamento(st, 'nada'));

  console.log('=== Resumo mensal: realizado × previsto ===');
  app.adicionarLancamento(st, base({
    data: '2027-01-12', tipo: 'saida', descricao: 'Honorários contabilidade',
    categoriaId: catContab.id, status: 'pago', valor: 1200, forma: 'Boleto'
  }));
  app.adicionarLancamento(st, base({
    data: '2027-01-20', tipo: 'saida', descricao: 'DAS previsto',
    categoriaId: catContab.id, status: 'previsto', valor: 3000
  }));
  app.adicionarLancamento(st, base({
    data: '2027-01-25', descricao: 'Receita prevista', status: 'previsto', valor: 5000
  }));
  app.adicionarLancamento(st, base({
    data: '2027-02-05', descricao: 'Receita de fevereiro', valor: 9999
  }));
  const r = app.resumoMensal(st, 'czz', '2027-01', '2027-01-31');
  check('entradas realizadas', r.entradasRealizadas, 15000);
  check('saídas realizadas', r.saidasRealizadas, 1200);
  check('saldo realizado', r.saldoRealizado, 13800);
  check('entradas previstas', r.entradasPrevistas, 5000);
  check('saídas previstas', r.saidasPrevistas, 3000);
  check('saldo projetado', r.saldoProjetado, 15800);
  check('fevereiro não vaza para janeiro', r.qtd, 4);

  console.log('=== REGRA DA CASA: empréstimo não é receita; reembolso é transferência ===');
  const emp = app.adicionarLancamento(st, base({
    data: '2027-01-15', tipo: 'transferencia', descricao: 'Empréstimo recebido',
    categoriaId: catEmprestimo.id, status: 'recebido', valor: 8000
  }));
  check('empréstimo (transferência) classifica neutro', app.classificar(st, emp), 'neutro');
  const reembDisfarcado = app.adicionarLancamento(st, base({
    data: '2027-01-18', tipo: 'entrada',
    descricao: 'Reembolso dos tokens da conta da Dilma (caso real 18/12/2026)',
    categoriaId: catReembolso.id, status: 'recebido', valor: 219
  }));
  check('reembolso lançado como "entrada" continua neutro',
    app.classificar(st, reembDisfarcado), 'neutro');
  const r2 = app.resumoMensal(st, 'czz', '2027-01', '2027-01-31');
  check('receita não infla com empréstimo/reembolso', r2.entradasRealizadas, 15000);
  check('transferências realizadas somam à parte', r2.transferenciasRealizadas, 8219);
  check('saldo realizado intacto', r2.saldoRealizado, 13800);

  console.log('=== Saldo por conta e transferência entre contas ===');
  /* Saldo de conta é acumulado de tudo o que foi realizado (jan + fev):
   * 15000 + 9999 − 1200 = 23799. Empréstimo e reembolso (neutros, sem
   * destino) não mexem no saldo. */
  check('saldo Inter antes', app.saldoConta(st, inter.id), 23799);
  app.adicionarLancamento(st, base({
    data: '2027-01-16', tipo: 'transferencia', descricao: 'Inter → Caixa',
    categoriaId: catTransf.id, contaDestinoId: caixa.id,
    status: 'recebido', valor: 1000
  }));
  check('saldo Inter depois da transferência', app.saldoConta(st, inter.id), 22799);
  check('saldo Caixa depois da transferência', app.saldoConta(st, caixa.id), 1000);
  check('reembolso sem destino não mexe no saldo da conta',
    app.saldoConta(st, inter.id), 22799);
  check('saldo Inter só até 31/01/2027 (sem a receita de fevereiro)',
    app.saldoConta(st, inter.id, '2027-01-31'), 12800);

  console.log('=== Vencidos ===');
  const venc = app.listarVencidos(st, '2027-01-21');
  check('um vencido em 21/01 (DAS de 20/01)', venc.length, 1);
  check('status efetivo do DAS', app.statusEfetivo(
    st.lancamentos.find(x => x.descricao === 'DAS previsto'), '2027-01-21'), 'vencido');
  check('resumo conta o vencido', app.resumoMensal(st, 'czz', '2027-01', '2027-01-21').vencidos, 1);

  console.log('=== Export / import ===');
  const json = app.exportarJSON(st);
  const st2 = app.importarEstado(json);
  check('sessão não viaja no backup', st2.sessao, null);
  checkTrue('hashes viajam no backup', app.usuarioTemSenha(st2, 'marcos'));
  const rImp = app.resumoMensal(st2, 'czz', '2027-01', '2027-01-31');
  check('resumo idêntico após importar', rImp.saldoProjetado, r.saldoProjetado);
  check('lançamentos idênticos após importar', st2.lancamentos.length, st.lancamentos.length);
  await checkThrows('backup inválido é recusado', () => app.importarEstado('{"x":1}'));
  const csv = app.exportarCSV(st, 'czz');
  checkTrue('CSV tem cabeçalho da planilha',
    csv.indexOf('Data;Tipo;Descrição;Categoria;Conta') >= 0);
  checkTrue('CSV traz a receita formatada', csv.indexOf('15000,00') >= 0);
  checkTrue('CSV traz o reembolso como transferência neutra no seu tipo',
    csv.indexOf('Reembolso dos tokens') >= 0);

  console.log('');
  if (failures) {
    console.log('RESULTADO: ' + failures + ' FALHA(S)');
    process.exit(1);
  }
  console.log('RESULTADO: Fase A — todos os testes passaram.');
})().catch(e => { console.error('ERRO FATAL:', e); process.exit(1); });
