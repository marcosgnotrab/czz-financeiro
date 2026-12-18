/* Teste dos 03 controles + vínculos + papéis CFO — executa o código de
 * produção (../app.js) em Node, no padrão das suítes do czz-gestao.
 *
 * Critérios de aceite (direção do Marcos, 18/12/2026):
 *  - 03 controles independentes (CZZ, Marcos Galeno, Dilma Borges):
 *    totais de um NÃO vazam para outro; cadastro de um controle não
 *    serve em lançamento de outro;
 *  - caso real inaugural: despesa CZZ de R$ 219,00 (tokens da conta da
 *    Dilma, 18/12/2026) paga pelo Marcos → despesa na CZZ + reembolso
 *    a receber no controle do Marcos; a baixa (CZZ paga o Marcos)
 *    zera o par sem virar receita em nenhum dos lados;
 *  - pró-labore CZZ → Marcos como transferência vinculada (neutra);
 *  - empréstimo entre controles nasce pendente e nunca é receita;
 *  - edição de um lado sincroniza o par; exclusão remove o vínculo
 *    inteiro (sem órfão);
 *  - papéis: mestres (Marcos/Dilma) × CFO (Alia/Mia) — CFO lança e
 *    organiza, mas não gerencia usuários nem exclui o já baixado;
 *  - autoria: criadoPor/editadoPor gravados, inclusive nos dois lados
 *    de um vínculo criado por CFO;
 *  - migração do estado v1 (controle único) para v2 (03 controles) sem
 *    perder lançamentos nem senhas.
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
function porNomeC(lista, controleId, nome) {
  return lista.find(x => x.nome === nome && x.controleId === controleId);
}

(async function main() {
  console.log('=== Estrutura dos 03 controles ===');
  const st = app.estadoInicial();
  check('três controles', st.controles.length, 3);
  check('controle 1', st.controles[0].id, 'czz');
  check('controle 2', st.controles[1].id, 'marcos');
  check('controle 3', st.controles[2].id, 'dilma');
  const inter = porNomeC(st.contas, 'czz', 'Banco Inter Empresas (CZZ)');
  const picpay = porNomeC(st.contas, 'marcos', 'PicPay');
  const ccMarcos = porNomeC(st.contas, 'marcos', 'Conta corrente');
  const ccDilma = porNomeC(st.contas, 'dilma', 'Conta corrente');
  checkTrue('Inter Empresas é da CZZ', !!inter);
  checkTrue('PicPay é do controle do Marcos', !!picpay);
  checkTrue('cada controle tem sua Conta corrente',
    !!ccMarcos && !!ccDilma && ccMarcos.id !== ccDilma.id);
  checkTrue('app nasce vazio de lançamentos', st.lancamentos.length === 0);

  console.log('=== Caso real inaugural: R$ 219,00 (tokens da Dilma) pagos pelo Marcos ===');
  const catServAssin = porNomeC(st.categorias, 'czz', 'Serviços e Assinaturas');
  const catReceitaCzz = porNomeC(st.categorias, 'czz', 'Receitas de Serviços');
  const ccGeralCzz = porNomeC(st.centrosCusto, 'czz', 'Geral');
  app.adicionarLancamento(st, {
    controleId: 'czz', data: '2026-12-05', tipo: 'entrada',
    descricao: 'Receita de serviço (Eletrotec)', categoriaId: catReceitaCzz.id,
    contaId: inter.id, contaDestinoId: null, fornecedor: '', forma: 'Pix',
    centroCustoId: ccGeralCzz.id, recorrente: false, status: 'recebido',
    valor: 1000, obs: '', criadoPor: 'marcos'
  });
  const par219 = app.criarReembolso(st, {
    controleId: 'czz', data: '2026-12-18', tipo: 'saida',
    descricao: 'Compra de tokens para a conta da Dilma',
    categoriaId: catServAssin.id, contaId: inter.id, contaDestinoId: null,
    fornecedor: 'ADYEN LATIN AMERICA', forma: 'Pix',
    centroCustoId: ccGeralCzz.id, recorrente: false, status: 'pago',
    valor: 219, obs: '', comprovante: 'https://drive.google.com/exemplo-tokens',
    controlePagadorId: 'marcos', contaPagadorId: picpay.id, criadoPor: 'alia'
  });
  check('origem fica na CZZ', par219.origem.controleId, 'czz');
  check('espelho fica no controle do Marcos', par219.espelho.controleId, 'marcos');
  checkTrue('mesmo vinculoId nos dois lados',
    par219.origem.vinculoId === par219.espelho.vinculoId);
  check('espelho é transferência (neutra)', par219.espelho.tipo, 'transferencia');
  check('espelho nasce pendente', par219.espelho.status, 'previsto');
  check('autoria da CFO na origem', par219.origem.criadoPor, 'alia');
  check('autoria da CFO no espelho', par219.espelho.criadoPor, 'alia');
  const rCzzDez = app.resumoMensal(st, 'czz', '2026-12', '2026-12-31');
  check('CZZ: despesa realizada de 219', rCzzDez.saidasRealizadas, 219);
  check('CZZ: receita realizada de 1000', rCzzDez.entradasRealizadas, 1000);
  const rMarcosDez = app.resumoMensal(st, 'marcos', '2026-12', '2026-12-31');
  check('Marcos: nenhuma receita com o adiantamento', rMarcosDez.entradasRealizadas, 0);
  check('Marcos: nenhuma despesa (a despesa é da CZZ)', rMarcosDez.saidasRealizadas, 0);
  check('saldo Inter NÃO cai (quem pagou foi o Marcos)', app.saldoConta(st, inter.id), 1000);
  check('saldo PicPay cai 219 (adiantou)', app.saldoConta(st, picpay.id), -219);
  const enc1 = app.encontroDeContas(st);
  const parCM = enc1.pares.find(p => p.a === 'czz' && p.b === 'marcos');
  check('encontro: CZZ é a devedora líquida', parCM.devedorLiquido, 'czz');
  check('encontro: valor líquido 219', parCM.valorLiquido, 219);
  check('encontro: 1 pendente', enc1.pendentes.length, 1);

  console.log('=== Baixa do reembolso de 219 (CZZ paga o Marcos) ===');
  app.baixarVinculo(st, par219.vinculoId, {
    data: '2026-12-20', deContaId: inter.id, paraContaId: picpay.id,
    forma: 'Pix', criadoPor: 'alia'
  });
  const vinc219 = app.buscarVinculo(st, par219.vinculoId);
  checkTrue('vínculo marcado como baixado', vinc219.baixado);
  check('espelho vira recebido na baixa', vinc219.espelho.status, 'recebido');
  check('saldo Inter após a baixa', app.saldoConta(st, inter.id), 781);
  check('saldo PicPay zerado após a baixa', app.saldoConta(st, picpay.id), 0);
  const rCzzDez2 = app.resumoMensal(st, 'czz', '2026-12', '2026-12-31');
  check('baixa NÃO vira despesa nova na CZZ', rCzzDez2.saidasRealizadas, 219);
  check('baixa NÃO vira receita na CZZ', rCzzDez2.entradasRealizadas, 1000);
  check('baixa NÃO vira receita no Marcos',
    app.resumoMensal(st, 'marcos', '2026-12', '2026-12-31').entradasRealizadas, 0);
  check('encontro zerado', app.encontroDeContas(st).pendentes.length, 0);

  console.log('=== Papéis Mestre × CFO ===');
  checkTrue('CFO pode lançar', app.pode(st, 'alia', 'lancar'));
  checkTrue('CFO pode organizar', app.pode(st, 'mia', 'organizar'));
  checkTrue('CFO pode baixar vínculo', app.pode(st, 'alia', 'baixar'));
  checkTrue('CFO NÃO gerencia usuários', !app.pode(st, 'alia', 'gerenciar-usuarios'));
  checkTrue('CFO NÃO altera senha de outro', !app.pode(st, 'mia', 'alterar-senha-de-outro'));
  checkTrue('CFO NÃO exclui controle', !app.pode(st, 'alia', 'excluir-controle'));
  checkTrue('CFO NÃO exclui o já baixado', !app.pode(st, 'alia', 'excluir-baixado'));
  checkTrue('mestre exclui o já baixado', app.pode(st, 'marcos', 'excluir-baixado'));
  checkTrue('mestre gerencia usuários', app.pode(st, 'dilma', 'gerenciar-usuarios'));
  checkTrue('usuário desconhecido não pode nada', !app.pode(st, 'ninguem', 'lancar'));
  await checkThrows('CFO não exclui vínculo já baixado',
    () => app.removerLancamento(st, par219.origem.id, 'alia'));
  const totalAntes = st.lancamentos.length;
  app.removerLancamento(st, par219.origem.id, 'marcos');
  check('mestre exclui vínculo baixado INTEIRO (par + baixa = 4 registros)',
    totalAntes - st.lancamentos.length, 4);
  checkTrue('sem órfão após a exclusão', !app.buscarVinculo(st, par219.vinculoId));

  console.log('=== Pró-labore CZZ → Marcos (transferência vinculada) ===');
  const st2 = app.estadoInicial();
  const inter2 = porNomeC(st2.contas, 'czz', 'Banco Inter Empresas (CZZ)');
  const ccM2 = porNomeC(st2.contas, 'marcos', 'Conta corrente');
  const catRec2 = porNomeC(st2.categorias, 'czz', 'Receitas de Serviços');
  const ccG2 = porNomeC(st2.centrosCusto, 'czz', 'Geral');
  app.adicionarLancamento(st2, {
    controleId: 'czz', data: '2027-01-05', tipo: 'entrada',
    descricao: 'Receita de serviço', categoriaId: catRec2.id, contaId: inter2.id,
    contaDestinoId: null, fornecedor: '', forma: 'Pix', centroCustoId: ccG2.id,
    recorrente: false, status: 'recebido', valor: 10000, obs: '', criadoPor: 'marcos'
  });
  const pl = app.criarTransferenciaEntreControles(st2, 'transferencia', {
    deControleId: 'czz', deContaId: inter2.id,
    paraControleId: 'marcos', paraContaId: ccM2.id,
    data: '2027-01-10', descricao: 'Pró-labore do Marcos — janeiro',
    forma: 'Pix', valor: 1621, obs: '', criadoPor: 'mia'
  });
  check('pró-labore: Inter cai para 8379', app.saldoConta(st2, inter2.id), 8379);
  check('pró-labore: conta do Marcos sobe 1621', app.saldoConta(st2, ccM2.id), 1621);
  check('pró-labore NÃO é despesa no resumo da CZZ',
    app.resumoMensal(st2, 'czz', '2027-01', '2027-01-31').saidasRealizadas, 0);
  check('pró-labore NÃO é receita no resumo do Marcos',
    app.resumoMensal(st2, 'marcos', '2027-01', '2027-01-31').entradasRealizadas, 0);
  checkTrue('transferência nasce quitada', app.buscarVinculo(st2, pl.vinculoId).baixado);
  check('autoria da Mia nos dois lados',
    pl.origem.criadoPor + '/' + pl.espelho.criadoPor, 'mia/mia');
  check('sem pendência no encontro', app.encontroDeContas(st2).pendentes.length, 0);

  console.log('=== Empréstimo entre controles (Marcos → CZZ) ===');
  const st3 = app.estadoInicial();
  const pic3 = porNomeC(st3.contas, 'marcos', 'PicPay');
  const inter3 = porNomeC(st3.contas, 'czz', 'Banco Inter Empresas (CZZ)');
  const emp = app.criarTransferenciaEntreControles(st3, 'emprestimo', {
    deControleId: 'marcos', deContaId: pic3.id,
    paraControleId: 'czz', paraContaId: inter3.id,
    data: '2026-12-18', descricao: 'Empréstimo do Marcos para a CZZ',
    forma: 'Pix', valor: 5000, obs: '', criadoPor: 'alia'
  });
  check('empréstimo: PicPay -5000', app.saldoConta(st3, pic3.id), -5000);
  check('empréstimo: Inter +5000', app.saldoConta(st3, inter3.id), 5000);
  check('empréstimo NÃO é receita da CZZ',
    app.resumoMensal(st3, 'czz', '2026-12', '2026-12-31').entradasRealizadas, 0);
  checkTrue('empréstimo nasce pendente', !app.buscarVinculo(st3, emp.vinculoId).baixado);
  const parEmp = app.encontroDeContas(st3).pares.find(p => p.a === 'czz' && p.b === 'marcos');
  check('encontro: CZZ deve ao Marcos', parEmp.devedorLiquido, 'czz');
  check('encontro: 5000 pendentes', parEmp.valorLiquido, 5000);
  app.baixarVinculo(st3, emp.vinculoId, {
    data: '2027-01-15', deContaId: inter3.id, paraContaId: pic3.id, criadoPor: 'marcos'
  });
  check('baixa do empréstimo: Inter zerado', app.saldoConta(st3, inter3.id), 0);
  check('baixa do empréstimo: PicPay zerado', app.saldoConta(st3, pic3.id), 0);
  check('baixa do empréstimo não gera receita em lado nenhum',
    app.resumoMensal(st3, 'czz', '2027-01', '2027-01-31').entradasRealizadas +
    app.resumoMensal(st3, 'marcos', '2027-01', '2027-01-31').entradasRealizadas, 0);

  console.log('=== Isolamento entre controles ===');
  const st4 = app.estadoInicial();
  const ccM4 = porNomeC(st4.contas, 'marcos', 'Conta corrente');
  const ccD4 = porNomeC(st4.contas, 'dilma', 'Conta corrente');
  const catSalM = porNomeC(st4.categorias, 'marcos', 'Salário e Pró-labore');
  const catAlimD = porNomeC(st4.categorias, 'dilma', 'Alimentação');
  const ccPessM = porNomeC(st4.centrosCusto, 'marcos', 'Pessoal');
  const ccPessD = porNomeC(st4.centrosCusto, 'dilma', 'Pessoal');
  app.adicionarLancamento(st4, {
    controleId: 'marcos', data: '2026-12-10', tipo: 'entrada',
    descricao: 'Pró-labore recebido', categoriaId: catSalM.id, contaId: ccM4.id,
    contaDestinoId: null, fornecedor: '', forma: 'Pix', centroCustoId: ccPessM.id,
    recorrente: false, status: 'recebido', valor: 3000, obs: '', criadoPor: 'marcos'
  });
  app.adicionarLancamento(st4, {
    controleId: 'dilma', data: '2026-12-11', tipo: 'saida',
    descricao: 'Mercado', categoriaId: catAlimD.id, contaId: ccD4.id,
    contaDestinoId: null, fornecedor: '', forma: 'Pix', centroCustoId: ccPessD.id,
    recorrente: false, status: 'pago', valor: 200, obs: '', criadoPor: 'dilma'
  });
  const rCzz4 = app.resumoMensal(st4, 'czz', '2026-12', '2026-12-31');
  check('CZZ não vê nada dos pessoais', rCzz4.qtd, 0);
  check('Marcos só vê a sua entrada',
    app.resumoMensal(st4, 'marcos', '2026-12', '2026-12-31').entradasRealizadas, 3000);
  check('Dilma só vê a sua saída',
    app.resumoMensal(st4, 'dilma', '2026-12', '2026-12-31').saidasRealizadas, 200);
  await checkThrows('conta de outro controle é recusada no lançamento',
    () => app.adicionarLancamento(st4, {
      controleId: 'marcos', data: '2026-12-12', tipo: 'entrada',
      descricao: 'cruzado', categoriaId: catSalM.id,
      contaId: porNomeC(st4.contas, 'czz', 'Banco Inter Empresas (CZZ)').id,
      contaDestinoId: null, fornecedor: '', forma: 'Pix', centroCustoId: ccPessM.id,
      recorrente: false, status: 'recebido', valor: 1, obs: ''
    }));
  checkTrue('CSV do Marcos não contém o lançamento da Dilma',
    app.exportarCSV(st4, 'marcos').indexOf('Mercado') < 0);
  checkTrue('CSV da CZZ não contém lançamentos pessoais',
    app.exportarCSV(st4, 'czz').indexOf('Pró-labore recebido') < 0);

  console.log('=== Edição sincroniza o par; exclusão não deixa órfão ===');
  const st5 = app.estadoInicial();
  const inter5 = porNomeC(st5.contas, 'czz', 'Banco Inter Empresas (CZZ)');
  const ccD5 = porNomeC(st5.contas, 'dilma', 'Conta corrente');
  const catCont5 = porNomeC(st5.categorias, 'czz', 'Contabilidade');
  const ccG5 = porNomeC(st5.centrosCusto, 'czz', 'Geral');
  const par5 = app.criarReembolso(st5, {
    controleId: 'czz', data: '2026-12-15', tipo: 'saida',
    descricao: 'Contabilidade paga pela Dilma', categoriaId: catCont5.id,
    contaId: inter5.id, contaDestinoId: null, fornecedor: 'Pontocontabil',
    forma: 'Pix', centroCustoId: ccG5.id, recorrente: false, status: 'pago',
    valor: 100, obs: '', controlePagadorId: 'dilma', contaPagadorId: ccD5.id,
    criadoPor: 'mia'
  });
  const ed = app.atualizarLancamento(st5, par5.origem.id, { valor: 150, data: '2026-12-16' }, 'alia');
  check('edição aplica na origem', ed.lancamento.valor, 150);
  check('edição sincroniza o valor do espelho', ed.par.valor, 150);
  check('edição sincroniza a data do espelho', ed.par.data, '2026-12-16');
  check('editadoPor carimbado na origem', ed.lancamento.editadoPor, 'alia');
  check('editadoPor carimbado no espelho', ed.par.editadoPor, 'alia');
  check('criadoPor preservado na edição', ed.lancamento.criadoPor, 'mia');
  app.removerLancamento(st5, par5.espelho.id, 'alia'); // CFO pode excluir pendente
  check('excluir um lado remove o vínculo inteiro', st5.lancamentos.length, 0);

  console.log('=== Migração v1 (controle único) → v2 (03 controles) ===');
  const baseV2 = app.estadoInicial();
  const interM = porNomeC(baseV2.contas, 'czz', 'Banco Inter Empresas (CZZ)');
  const catRecM = porNomeC(baseV2.categorias, 'czz', 'Receitas de Serviços');
  const ccGM = porNomeC(baseV2.centrosCusto, 'czz', 'Geral');
  function semControle(lista) {
    return lista.filter(c => c.controleId === 'czz').map(c => {
      const x = Object.assign({}, c); delete x.controleId; return x;
    });
  }
  const v1 = {
    versao: 1,
    usuarios: [{ id: 'marcos', nome: 'Marcos Oliveira', sal: 'sal-falso', hash: 'hash-falso' }],
    sessao: null,
    contas: semControle(baseV2.contas),
    categorias: semControle(baseV2.categorias),
    centrosCusto: semControle(baseV2.centrosCusto),
    lancamentos: [{
      id: 'lanc-antigo-1', data: '2026-12-02', tipo: 'entrada',
      descricao: 'Receita antiga (v1)', categoriaId: catRecM.id, contaId: interM.id,
      contaDestinoId: null, fornecedor: '', forma: 'Pix', centroCustoId: ccGM.id,
      recorrente: false, status: 'recebido', valor: 700, obs: ''
    }]
  };
  const mig = app.importarEstado(JSON.stringify(v1));
  check('migração sobe a versão', mig.versao, 2);
  check('lançamento antigo ganha o controle CZZ', mig.lancamentos[0].controleId, 'czz');
  check('resumo migrado confere',
    app.resumoMensal(mig, 'czz', '2026-12', '2026-12-31').entradasRealizadas, 700);
  checkTrue('controle do Marcos nasce na migração (PicPay)',
    !!porNomeC(mig.contas, 'marcos', 'PicPay'));
  checkTrue('controle da Dilma nasce na migração',
    !!porNomeC(mig.contas, 'dilma', 'Conta corrente'));
  checkTrue('senha do Marcos sobrevive à migração', app.usuarioTemSenha(mig, 'marcos'));
  checkTrue('CFO Alia nasce sem senha (primeiro acesso)',
    !app.usuarioTemSenha(mig, 'alia'));

  console.log('=== Export/import v2 preserva vínculos, autoria e comprovante ===');
  const st6 = app.estadoInicial();
  const inter6 = porNomeC(st6.contas, 'czz', 'Banco Inter Empresas (CZZ)');
  const pic6 = porNomeC(st6.contas, 'marcos', 'PicPay');
  const catSA6 = porNomeC(st6.categorias, 'czz', 'Serviços e Assinaturas');
  const ccG6 = porNomeC(st6.centrosCusto, 'czz', 'Geral');
  app.criarReembolso(st6, {
    controleId: 'czz', data: '2026-12-18', tipo: 'saida',
    descricao: 'Compra de tokens para a conta da Dilma', categoriaId: catSA6.id,
    contaId: inter6.id, contaDestinoId: null, fornecedor: 'ADYEN LATIN AMERICA',
    forma: 'Pix', centroCustoId: ccG6.id, recorrente: false, status: 'pago',
    valor: 219, obs: '', comprovante: 'https://drive.google.com/exemplo-tokens',
    controlePagadorId: 'marcos', contaPagadorId: pic6.id, criadoPor: 'alia'
  });
  const st6b = app.importarEstado(app.exportarJSON(st6));
  check('vínculos sobrevivem ao backup', app.listarVinculos(st6b).length, 1);
  check('encontro idêntico após importar',
    app.encontroDeContas(st6b).pares.find(p => p.a === 'czz' && p.b === 'marcos').valorLiquido, 219);
  const org6 = st6b.lancamentos.find(l => l.vinculoPapel === 'origem');
  check('comprovante sobrevive ao backup', org6.comprovante, 'https://drive.google.com/exemplo-tokens');
  check('autoria sobrevive ao backup', org6.criadoPor, 'alia');
  checkTrue('CSV da CZZ traz a coluna de autoria',
    app.exportarCSV(st6b, 'czz').indexOf('Lançado por') >= 0);

  console.log('');
  if (failures) {
    console.log('RESULTADO: ' + failures + ' FALHA(S)');
    process.exit(1);
  }
  console.log('RESULTADO: 03 controles + vínculos + CFO — todos os testes passaram.');
})().catch(e => { console.error('ERRO FATAL:', e); process.exit(1); });
