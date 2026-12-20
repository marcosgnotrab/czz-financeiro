/* CZZ Financeiro — Gestão financeira da Concretizze/CZZ, do Marcos
 * Galeno e da Dilma Borges: 03 controles independentes, com vínculos.
 *
 * JS puro, sem build, sem servidor. Os dados vivem no navegador
 * (localStorage) de quem usa; nada é enviado a lugar nenhum.
 * Backup: export/import JSON (os 03 controles) e export CSV por controle.
 *
 * Arquitetura (direção do Marcos, 18/12/2026):
 *  - 03 controles independentes: CZZ (empresa), Marcos Galeno (pessoal)
 *    e Dilma Borges (pessoal). Contas, categorias, centros de custo,
 *    lançamentos, dashboard e resumo são de cada controle — os totais
 *    de um NÃO vazam para outro.
 *  - Vínculos ligam os controles: um lançamento pode nascer amarrado a
 *    um par no outro controle (mesmo vinculoId). Casos: despesa de um
 *    controle paga por outro (reembolso), transferência entre controles
 *    (baixa de reembolso, pró-labore, dividendos) e empréstimo entre
 *    controles. O Encontro de Contas consolida quem deve a quem.
 *
 * Regras da casa (inegociáveis, com teste):
 *  - realizado (Pago/Recebido) separado de previsto (Previsto/Vencido);
 *  - empréstimo NUNCA é receita: entra como Transferência (neutro);
 *  - reembolso NUNCA é receita: é Transferência (encontro de contas);
 *  - valores sempre numéricos; data sempre data.
 *
 * O mesmo arquivo roda no navegador (UI) e em Node (testes), como no
 * app irmão czz-gestao: a lógica pura é exportada via module.exports.
 */
'use strict';

/* ============================== Constantes ============================== */

var STORAGE_KEY = 'czz-financeiro-v1';

/* Usuários do sistema e papéis (direção do Marcos, 18/12/2026):
 *  - Mestre: Marcos e Dilma — donos; tudo, inclusive gerenciar
 *    usuários, as senhas e excluir o que já está baixado.
 *  - CFO: Alia e Mia — as agentes que operam o fluxo financeiro do
 *    dia a dia: lançar, editar e organizar (lançamentos, categorias,
 *    contas, centros de custo e vínculos) nos 03 controles. CFO NÃO
 *    gerencia usuários, NÃO altera senha de mestre, NÃO exclui
 *    controle e NÃO exclui lançamento/vínculo já baixado (só mestre).
 * Todo lançamento guarda a autoria: criadoPor e, se editado, editadoPor. */
var USUARIOS = [
  { id: 'marcos', nome: 'Marcos Oliveira', papel: 'mestre' },
  { id: 'dilma', nome: 'Dilma Borges Oliveira', papel: 'mestre' },
  { id: 'alia', nome: 'Alia (CFO)', papel: 'cfo' },
  { id: 'mia', nome: 'Mia (CFO)', papel: 'cfo' }
];
var USUARIOS_MESTRES = USUARIOS.filter(function (u) { return u.papel === 'mestre'; });

function papelUsuario(st, userId) {
  var u = (st.usuarios || []).find(function (x) { return x.id === userId; });
  if (u && u.papel) return u.papel;
  var def = USUARIOS.find(function (x) { return x.id === userId; });
  return def ? def.papel : null;
}

function nomeUsuario(st, userId) {
  var u = (st.usuarios || []).find(function (x) { return x.id === userId; });
  if (u) return u.nome;
  var def = USUARIOS.find(function (x) { return x.id === userId; });
  return def ? def.nome : (userId || '—');
}

/* Matriz de permissões Mestre × CFO (testada):
 *  - 'lancar', 'editar', 'organizar', 'criar-vinculo', 'baixar': todos.
 *  - 'gerenciar-usuarios', 'alterar-senha-de-outro', 'excluir-controle',
 *    'excluir-baixado': só mestre. */
var ACOES_SO_MESTRE = ['gerenciar-usuarios', 'alterar-senha-de-outro',
  'excluir-controle', 'excluir-baixado'];
function pode(st, userId, acao) {
  var papel = papelUsuario(st, userId);
  if (!papel) return false;
  if (ACOES_SO_MESTRE.indexOf(acao) >= 0) return papel === 'mestre';
  return true;
}

/* Os 03 controles: independentes, com vínculos entre si. */
var CONTROLES = [
  { id: 'czz', nome: 'Financeiro CZZ', curto: 'CZZ' },
  { id: 'marcos', nome: 'Financeiro Marcos Galeno', curto: 'Marcos Galeno' },
  { id: 'dilma', nome: 'Financeiro Dilma Borges', curto: 'Dilma Borges' }
];

var TIPOS = ['entrada', 'saida', 'transferencia'];
var STATUS_LISTA = ['pago', 'recebido', 'previsto', 'cancelado'];
var FORMAS = ['Pix', 'Boleto', 'Cartão de crédito', 'Cartão de débito',
  'Transferência', 'Débito automático', 'Dinheiro', 'Outro'];
var NATUREZAS = ['receita', 'despesa', 'neutra'];
var VINCULO_TIPOS = ['reembolso', 'transferencia', 'emprestimo'];

var MESES_NOMES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho',
  'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];

/* ---------- Estruturas iniciais por controle (editáveis) ---------- */
/* O app nasce vazio de lançamentos; os cadastros abaixo são só a
 * estrutura inicial de cada controle, tudo editável na aba Cadastros. */

var ESTRUTURA_CZZ = {
  contas: [
    { nome: 'Banco Inter Empresas (CZZ)', saldoInicial: 0 },
    { nome: 'Caixa', saldoInicial: 0 }
  ],
  categorias: [
    { nome: 'Receitas de Serviços', natureza: 'receita' },
    { nome: 'Outras entradas', natureza: 'receita' },
    { nome: 'Serviços e Assinaturas', natureza: 'despesa' },
    { nome: 'Contabilidade', natureza: 'despesa' },
    { nome: 'Impostos e Taxas', natureza: 'despesa' },
    { nome: 'Pró-labore', natureza: 'despesa' },
    { nome: 'Dividendos', natureza: 'despesa' },
    { nome: 'Tarifas e custos bancários', natureza: 'despesa' },
    { nome: 'Outras saídas', natureza: 'despesa' },
    { nome: 'Reembolsos', natureza: 'neutra' },
    { nome: 'Empréstimos e financiamentos', natureza: 'neutra' },
    { nome: 'Transferências entre contas', natureza: 'neutra' }
  ],
  centros: ['Geral', 'Administrativo', 'Fiscal e Contábil',
    'Projetos e Obras', 'Comercial e Marca']
};

/* Estrutura pessoal genérica, derivada do modelo da planilha pessoal
 * do Marcos — categorias pessoais usuais, sem nenhum dado real. */
var ESTRUTURA_PESSOAL = {
  categorias: [
    { nome: 'Salário e Pró-labore', natureza: 'receita' },
    { nome: 'Receitas de serviços', natureza: 'receita' },
    { nome: 'Outras entradas', natureza: 'receita' },
    { nome: 'Moradia', natureza: 'despesa' },
    { nome: 'Alimentação', natureza: 'despesa' },
    { nome: 'Transporte', natureza: 'despesa' },
    { nome: 'Saúde', natureza: 'despesa' },
    { nome: 'Família', natureza: 'despesa' },
    { nome: 'Lazer', natureza: 'despesa' },
    { nome: 'Assinaturas e serviços', natureza: 'despesa' },
    { nome: 'Compras', natureza: 'despesa' },
    { nome: 'Impostos e taxas pessoais', natureza: 'despesa' },
    { nome: 'Outras saídas', natureza: 'despesa' },
    { nome: 'Reembolsos', natureza: 'neutra' },
    { nome: 'Empréstimos e financiamentos', natureza: 'neutra' },
    { nome: 'Transferências entre contas', natureza: 'neutra' }
  ],
  centros: ['Pessoal', 'Família', 'Casa', 'Trabalho']
};

var ESTRUTURAS_INICIAIS = {
  czz: ESTRUTURA_CZZ,
  marcos: {
    contas: [
      { nome: 'PicPay', saldoInicial: 0 },
      { nome: 'Conta corrente', saldoInicial: 0 },
      { nome: 'Cartão de crédito', saldoInicial: 0 },
      { nome: 'Dinheiro', saldoInicial: 0 }
    ],
    categorias: ESTRUTURA_PESSOAL.categorias,
    centros: ESTRUTURA_PESSOAL.centros
  },
  dilma: {
    contas: [
      { nome: 'Conta corrente', saldoInicial: 0 },
      { nome: 'Cartão de crédito', saldoInicial: 0 },
      { nome: 'Dinheiro', saldoInicial: 0 }
    ],
    categorias: ESTRUTURA_PESSOAL.categorias,
    centros: ESTRUTURA_PESSOAL.centros
  }
};

/* ============================== Utilidades ============================== */

function uid(prefixo) {
  return (prefixo || 'id') + '-' + Date.now().toString(36) + '-' +
    Math.floor(Math.random() * 1e9).toString(36);
}

function round2(v) { return Math.round((Number(v) || 0) * 100) / 100; }

function hojeISO() {
  var d = new Date();
  var m = String(d.getMonth() + 1).padStart(2, '0');
  var dia = String(d.getDate()).padStart(2, '0');
  return d.getFullYear() + '-' + m + '-' + dia;
}

function dataValida(iso) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso || '')) return false;
  var p = iso.split('-').map(Number);
  var d = new Date(Date.UTC(p[0], p[1] - 1, p[2]));
  return d.getUTCFullYear() === p[0] && d.getUTCMonth() === p[1] - 1 &&
    d.getUTCDate() === p[2];
}

function fmtData(iso) {
  if (!dataValida(iso)) return '—';
  var p = iso.split('-');
  return p[2] + '/' + p[1] + '/' + p[0];
}

function fmtBRL(v) {
  return new Intl.NumberFormat('pt-BR', {
    style: 'currency', currency: 'BRL'
  }).format(Number(v) || 0);
}

function mesDe(iso) { return (iso || '').slice(0, 7); }

function nomeMes(mesKey) {
  var p = (mesKey || '').split('-');
  var idx = Number(p[1]) - 1;
  return (MESES_NOMES[idx] || '') + ' de ' + p[0];
}

function somarMes(mesKey, delta) {
  var p = mesKey.split('-').map(Number);
  var d = new Date(Date.UTC(p[0], p[1] - 1 + delta, 1));
  var m = String(d.getUTCMonth() + 1).padStart(2, '0');
  return d.getUTCFullYear() + '-' + m;
}

function esc(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/* ============================== Controles ============================== */

function buscarControle(st, controleId) {
  return (st.controles || []).find(function (c) { return c.id === controleId; }) || null;
}

function nomeControle(controleId) {
  var c = CONTROLES.find(function (x) { return x.id === controleId; });
  return c ? c.nome : controleId;
}

function curtoControle(controleId) {
  var c = CONTROLES.find(function (x) { return x.id === controleId; });
  return c ? c.curto : controleId;
}

function contasDoControle(st, controleId) {
  return st.contas.filter(function (c) { return c.controleId === controleId; });
}
function categoriasDoControle(st, controleId) {
  return st.categorias.filter(function (c) { return c.controleId === controleId; });
}
function centrosDoControle(st, controleId) {
  return st.centrosCusto.filter(function (c) { return c.controleId === controleId; });
}
function lancamentosDoControle(st, controleId) {
  return st.lancamentos.filter(function (l) { return l.controleId === controleId; });
}

/* Primeira conta ativa do controle (padrão p/ contrapartidas). */
function contaPadrao(st, controleId) {
  return contasDoControle(st, controleId).find(function (c) { return c.ativa; }) || null;
}
function centroPadrao(st, controleId) {
  return centrosDoControle(st, controleId).find(function (c) { return c.ativa; }) || null;
}
/* Categoria neutra de um controle pelo nome (Reembolsos, Empréstimos…);
 * cai para a primeira neutra ativa se o nome não existir. */
function categoriaNeutra(st, controleId, nome) {
  var lista = categoriasDoControle(st, controleId);
  return lista.find(function (c) { return c.nome === nome && c.natureza === 'neutra'; }) ||
    lista.find(function (c) { return c.natureza === 'neutra' && c.ativa; }) || null;
}

/* ============================== Estado ============================== */

function montarCadastros(controleId) {
  var e = ESTRUTURAS_INICIAIS[controleId];
  return {
    contas: e.contas.map(function (c) {
      return { id: uid('conta'), controleId: controleId, nome: c.nome, saldoInicial: c.saldoInicial, ativa: true };
    }),
    categorias: e.categorias.map(function (c) {
      return { id: uid('cat'), controleId: controleId, nome: c.nome, natureza: c.natureza, ativa: true };
    }),
    centrosCusto: e.centros.map(function (n) {
      return { id: uid('cc'), controleId: controleId, nome: n, ativa: true };
    })
  };
}

function estadoInicial() {
  var st = {
    versao: 2,
    usuarios: USUARIOS.map(function (u) {
      return { id: u.id, nome: u.nome, papel: u.papel, sal: null, hash: null };
    }),
    sessao: null,
    controles: CONTROLES.map(function (c) {
      return { id: c.id, nome: c.nome, ativa: true };
    }),
    controleAtual: 'czz',
    contas: [],
    categorias: [],
    centrosCusto: [],
    lancamentos: []
  };
  CONTROLES.forEach(function (c) {
    var cad = montarCadastros(c.id);
    st.contas = st.contas.concat(cad.contas);
    st.categorias = st.categorias.concat(cad.categorias);
    st.centrosCusto = st.centrosCusto.concat(cad.centrosCusto);
  });
  return st;
}

/* Armazenamento: localStorage no navegador; memória em Node/testes. */
var memoriaStorage = {};
function storageGet(chave) {
  try {
    if (typeof localStorage !== 'undefined') return localStorage.getItem(chave);
  } catch (e) { /* sem localStorage */ }
  return Object.prototype.hasOwnProperty.call(memoriaStorage, chave)
    ? memoriaStorage[chave] : null;
}
function storageSet(chave, valor) {
  if (typeof localStorage !== 'undefined') {
    localStorage.setItem(chave, valor);
    return;
  }
  memoriaStorage[chave] = valor;
}

function carregarEstado() {
  var bruto = storageGet(STORAGE_KEY);
  if (!bruto) return estadoInicial();
  try {
    return importarEstado(bruto);
  } catch (e) {
    return estadoInicial();
  }
}

/* Modo remoto (Supabase): ativo só quando config.js + supabase-client.js
 * estão presentes no navegador. Sem config, MODO_REMOTO é false e o app
 * é 100% local — os testes em Node rodam sempre no modo local. */
var MODO_REMOTO = (typeof window !== 'undefined' && !!window.CZZSupabase);
var syncTimer = null;
var erroSalvamento = null;

function atualizarIndicadorSalvamento(texto, falhou) {
  if (typeof document === 'undefined') return;
  var indicador = document.getElementById('save-status');
  if (!indicador) return;
  indicador.textContent = texto;
  indicador.className = falhou ? 'save-status save-status-error' : 'save-status';
}

function salvarConcluido() {
  erroSalvamento = null;
  atualizarIndicadorSalvamento('Salvo às ' +
    new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }), false);
  if (typeof document !== 'undefined') {
    var banner = document.getElementById('save-error-banner');
    if (banner) banner.hidden = true;
  }
}

function mostrarErroSalvamento(erro, origem) {
  erroSalvamento = erro || new Error('Falha desconhecida');
  atualizarIndicadorSalvamento('Erro ao salvar — tente novamente', true);
  if (typeof document === 'undefined') return;
  var banner = document.getElementById('save-error-banner');
  var mensagem = document.getElementById('save-error-message');
  if (mensagem) {
    mensagem.textContent = origem === 'local'
      ? 'Não foi possível gravar os dados neste navegador. Confira o espaço disponível e tente novamente.'
      : 'Não foi possível sincronizar os dados com o servidor. Confira sua conexão e tente novamente.';
  }
  if (banner) banner.hidden = false;
}

function gravarEstadoLocal(st) {
  try {
    storageSet(STORAGE_KEY, JSON.stringify(st));
    return true;
  } catch (e) {
    mostrarErroSalvamento(e, 'local');
    return false;
  }
}

function atualizarSyncStatus(ok, detalhe) {
  if (typeof document === 'undefined') return;
  var alvo = document.getElementById('sync-status');
  if (!alvo) return;
  alvo.textContent = ok
    ? '☁ Supabase sincronizado'
    : '⚠ Falha ao sincronizar com o Supabase' + (detalhe ? ': ' + detalhe : '') +
      ' — os dados seguem salvos localmente.';
}

function salvarEstado(st) {
  if (!gravarEstadoLocal(st)) return false;
  atualizarIndicadorSalvamento(erroSalvamento
    ? 'Erro ao salvar — tentando novamente'
    : 'Salvando…', !!erroSalvamento);
  if (MODO_REMOTO && window.CZZSupabase.logado()) {
    clearTimeout(syncTimer);
    syncTimer = setTimeout(async function () {
      syncTimer = null;
      try {
        await window.CZZSupabase.sincronizar(st);
        atualizarSyncStatus(true);
        salvarConcluido();
      } catch (e) {
        atualizarSyncStatus(false, e.message);
        mostrarErroSalvamento(e, 'remoto');
      }
    }, 600);
  } else {
    salvarConcluido();
  }
  return true;
}

/* Sync imediato e aguardado, sem debounce: cancela qualquer sync
 * agendado — inclusive o de um estado ANTERIOR, cuja closure guarda o
 * estado velho —, grava o estado localmente e envia ao Supabase na
 * hora. Retorna true se sincronizou (ou se não há o que sincronizar:
 * modo local ou sessão remota encerrada) e false se o envio falhou;
 * o status no topo reflete o resultado e quem chama decide o aviso,
 * sem fingir sucesso. Usado na importação de backup no modo remoto:
 * esperar o debounce deixava a importação à mercê de um novo login,
 * que cancelava o timer e baixava o estado antigo do banco por cima
 * do importado — a importação "não aplicava nada", sem erro visível. */
async function sincronizarEstadoAgora(st) {
  if (!gravarEstadoLocal(st)) return false;
  atualizarIndicadorSalvamento(erroSalvamento
    ? 'Erro ao salvar — tentando novamente'
    : 'Salvando…', !!erroSalvamento);
  if (!MODO_REMOTO || !window.CZZSupabase.logado()) {
    salvarConcluido();
    return true;
  }
  clearTimeout(syncTimer);
  syncTimer = null;
  try {
    await window.CZZSupabase.sincronizar(st);
    atualizarSyncStatus(true);
    salvarConcluido();
    return true;
  } catch (e) {
    atualizarSyncStatus(false, e.message);
    mostrarErroSalvamento(e, 'remoto');
    return false;
  }
}

function ligarIndicadorSalvamento() {
  el('save-error-retry').addEventListener('click', function () {
    salvarEstado(S);
  });
  el('save-error-export').addEventListener('click', function () {
    baixarArquivo('czz-financeiro-backup-' + hojeISO() + '.json',
      exportarJSON(S), 'application/json');
  });
}

function atualizarMedidorArmazenamento() {
  var resumo = el('local-storage-summary');
  var medidor = el('local-storage-meter');
  var aviso = el('local-storage-warning');
  if (!resumo || !medidor || !aviso) return;
  try {
    var usado = 0;
    for (var i = 0; i < localStorage.length; i++) {
      var chave = localStorage.key(i);
      var valor = localStorage.getItem(chave) || '';
      usado += (chave.length + valor.length) * 2;
    }
    var limiteEstimado = 5 * 1024 * 1024;
    var percentual = Math.round(usado / limiteEstimado * 100);
    medidor.value = Math.min(percentual, 100);
    resumo.textContent = 'Uso estimado: ' + (usado / 1024).toFixed(0) +
      ' KB de 5 MB (' + percentual + '%).';
    aviso.hidden = usado / limiteEstimado <= 0.8;
  } catch (e) {
    resumo.textContent = 'Não foi possível medir o armazenamento local neste navegador.';
    medidor.value = 0;
    aviso.hidden = true;
  }
}

/* Migração v1 → v2: o estado da versão de controle único era todo da
 * CZZ — contas, categorias, centros e lançamentos ganham controleId
 * 'czz', os controles Marcos/Dilma nascem com a estrutura inicial e
 * nenhum lançamento ou senha se perde. */
function migrarEstado(st) {
  if (st && Number(st.versao) >= 2) return st;
  var out = st || {};
  out.contas = (out.contas || []).map(function (c) {
    if (!c.controleId) c.controleId = 'czz';
    return c;
  });
  out.categorias = (out.categorias || []).map(function (c) {
    if (!c.controleId) c.controleId = 'czz';
    return c;
  });
  out.centrosCusto = (out.centrosCusto || []).map(function (c) {
    if (!c.controleId) c.controleId = 'czz';
    return c;
  });
  out.lancamentos = (out.lancamentos || []).map(function (l) {
    if (!l.controleId) l.controleId = 'czz';
    return l;
  });
  out.controles = CONTROLES.map(function (c) {
    return { id: c.id, nome: c.nome, ativa: true };
  });
  ['marcos', 'dilma'].forEach(function (cid) {
    var cad = montarCadastros(cid);
    out.contas = out.contas.concat(cad.contas);
    out.categorias = out.categorias.concat(cad.categorias);
    out.centrosCusto = out.centrosCusto.concat(cad.centrosCusto);
  });
  out.controleAtual = 'czz';
  out.versao = 2;
  return out;
}

/* Valida e normaliza um estado vindo de JSON (backup ou storage).
 * Aceita v1 (controle único) e v2 (03 controles) — v1 é migrado. */
function importarEstado(texto) {
  var bruto = typeof texto === 'string' ? JSON.parse(texto) : texto;
  if (!bruto || typeof bruto !== 'object') throw new Error('Backup inválido: não é um objeto JSON.');
  if (!Array.isArray(bruto.lancamentos)) throw new Error('Backup inválido: lançamentos ausentes.');
  if (!Array.isArray(bruto.contas) || !Array.isArray(bruto.categorias) ||
      !Array.isArray(bruto.centrosCusto)) {
    throw new Error('Backup inválido: cadastros ausentes.');
  }
  var st = migrarEstado(bruto);
  var base = estadoInicial();
  var out = {
    versao: 2,
    usuarios: base.usuarios.map(function (u) {
      var salvo = (st.usuarios || []).find(function (x) { return x.id === u.id; });
      return {
        id: u.id, nome: u.nome, papel: u.papel,
        sal: salvo && salvo.sal ? String(salvo.sal) : null,
        hash: salvo && salvo.hash ? String(salvo.hash) : null
      };
    }),
    sessao: null,
    controles: CONTROLES.map(function (c) {
      return { id: c.id, nome: c.nome, ativa: true };
    }),
    controleAtual: CONTROLES.some(function (c) { return c.id === st.controleAtual; })
      ? st.controleAtual : 'czz',
    contas: st.contas.map(normalizarConta),
    categorias: st.categorias.map(normalizarCategoria),
    centrosCusto: st.centrosCusto.map(normalizarCentro),
    lancamentos: st.lancamentos.map(normalizarLancamento)
  };
  /* Integridade dos vínculos: par órfão (vinculoId sem os dois lados)
   * tem os campos de vínculo limpos na importação — nunca entra
   * silenciosamente como vínculo quebrado. */
  repararVinculosOrfaos(out);
  out.lancamentos.forEach(function (l) {
    var chk = validarLancamento(out, l);
    if (!chk.ok) throw new Error('Backup inválido: ' + chk.erro);
  });
  return out;
}

function exportarJSON(st) {
  var copia = JSON.parse(JSON.stringify(st));
  copia.sessao = null;
  return JSON.stringify(copia, null, 2);
}

/* Decisão pura: qual sessão vale depois de importar um backup.
 * - Modo remoto COM sessão do Supabase ativa: a sessão NÃO depende da
 *   senha local — quem autentica é o Supabase Auth e os usuários do
 *   estado importado não têm sal/hash local. Preserva a sessão se o
 *   usuário continua existindo no estado importado. (Era aqui o bug:
 *   exigir senha local derrubava o login a cada importação remota.)
 * - Modo remoto SEM sessão remota ativa: nenhuma sessão.
 * - Modo local: preserva só se o usuário da sessão antiga continua
 *   existindo no backup E tem senha nele (comportamento histórico). */
function sessaoPosImportacao(remoto, remotoLogado, sessaoAntiga, estadoNovo) {
  if (!sessaoAntiga) return null;
  if (remoto) {
    if (!remotoLogado) return null;
    return buscarUsuario(estadoNovo, sessaoAntiga) ? sessaoAntiga : null;
  }
  return usuarioTemSenha(estadoNovo, sessaoAntiga) ? sessaoAntiga : null;
}

/* ============================== Autenticação ============================== */
/* Senha nunca em texto: guarda-se sal + SHA-256(sal + senha), só no
 * navegador. Sem servidor, sem recuperação automática (ver README). */

function gerarSal() {
  var bytes = new Uint8Array(16);
  globalThis.crypto.getRandomValues(bytes);
  return Array.from(bytes).map(function (b) {
    return b.toString(16).padStart(2, '0');
  }).join('');
}

async function sha256Hex(texto) {
  var buf = await globalThis.crypto.subtle.digest(
    'SHA-256', new TextEncoder().encode(texto));
  return Array.from(new Uint8Array(buf)).map(function (b) {
    return b.toString(16).padStart(2, '0');
  }).join('');
}

function buscarUsuario(st, userId) {
  return st.usuarios.find(function (u) { return u.id === userId; }) || null;
}

function usuarioTemSenha(st, userId) {
  var u = buscarUsuario(st, userId);
  return !!(u && u.hash);
}

async function definirSenha(st, userId, senha, confirmacao) {
  var u = buscarUsuario(st, userId);
  if (!u) throw new Error('Usuário desconhecido.');
  if (!senha || senha.length < 6) throw new Error('A senha precisa de pelo menos 6 caracteres.');
  if (senha !== confirmacao) throw new Error('A confirmação não bate com a senha.');
  u.sal = gerarSal();
  u.hash = await sha256Hex(u.sal + '::' + senha);
  return true;
}

async function verificarSenha(st, userId, senha) {
  var u = buscarUsuario(st, userId);
  if (!u || !u.hash) return false;
  var h = await sha256Hex(u.sal + '::' + (senha || ''));
  return h === u.hash;
}

async function login(st, userId, senha) {
  if (!usuarioTemSenha(st, userId)) {
    throw new Error('Primeiro acesso: defina a senha deste usuário antes de entrar.');
  }
  var ok = await verificarSenha(st, userId, senha);
  if (!ok) throw new Error('Senha incorreta.');
  st.sessao = userId;
  return buscarUsuario(st, userId);
}

function logout(st) { st.sessao = null; }

async function trocarSenha(st, userId, senhaAtual, novaSenha, confirmacao) {
  var ok = await verificarSenha(st, userId, senhaAtual);
  if (!ok) throw new Error('A senha atual está incorreta.');
  return definirSenha(st, userId, novaSenha, confirmacao);
}

/* ============================== Cadastros ============================== */

function normalizarConta(c) {
  return {
    id: String(c.id || uid('conta')),
    controleId: CONTROLES.some(function (x) { return x.id === c.controleId; })
      ? c.controleId : 'czz',
    nome: String(c.nome || '').trim(),
    saldoInicial: round2(c.saldoInicial),
    ativa: c.ativa !== false
  };
}
function normalizarCategoria(c) {
  return {
    id: String(c.id || uid('cat')),
    controleId: CONTROLES.some(function (x) { return x.id === c.controleId; })
      ? c.controleId : 'czz',
    nome: String(c.nome || '').trim(),
    natureza: NATUREZAS.indexOf(c.natureza) >= 0 ? c.natureza : 'despesa',
    ativa: c.ativa !== false
  };
}
function normalizarCentro(c) {
  return {
    id: String(c.id || uid('cc')),
    controleId: CONTROLES.some(function (x) { return x.id === c.controleId; })
      ? c.controleId : 'czz',
    nome: String(c.nome || '').trim(),
    ativa: c.ativa !== false
  };
}

function mapaPorId(lista) {
  var m = {};
  lista.forEach(function (x) { m[x.id] = x; });
  return m;
}

/* ============================== Lançamentos ============================== */

function normalizarLancamento(l) {
  return {
    id: String(l.id || uid('lanc')),
    controleId: CONTROLES.some(function (x) { return x.id === l.controleId; })
      ? l.controleId : 'czz',
    data: String(l.data || ''),
    tipo: TIPOS.indexOf(l.tipo) >= 0 ? l.tipo : 'saida',
    descricao: String(l.descricao || '').trim(),
    categoriaId: String(l.categoriaId || ''),
    contaId: String(l.contaId || ''),
    contaDestinoId: l.contaDestinoId ? String(l.contaDestinoId) : null,
    fornecedor: String(l.fornecedor || '').trim(),
    forma: FORMAS.indexOf(l.forma) >= 0 ? l.forma : 'Outro',
    centroCustoId: String(l.centroCustoId || ''),
    recorrente: !!l.recorrente,
    status: STATUS_LISTA.indexOf(l.status) >= 0 ? l.status : 'previsto',
    valor: round2(l.valor),
    obs: String(l.obs || '').trim(),
    /* Fluxo de hoje: o comprovante (link do Drive) fica vinculado ao
     * lançamento, e a autoria é registrada — quem lançou e quem editou. */
    comprovante: String(l.comprovante || '').trim(),
    criadoPor: USUARIOS.some(function (u) { return u.id === l.criadoPor; })
      ? l.criadoPor : null,
    editadoPor: USUARIOS.some(function (u) { return u.id === l.editadoPor; })
      ? l.editadoPor : null,
    /* Vínculo entre controles (par com o mesmo vinculoId): */
    vinculoId: l.vinculoId ? String(l.vinculoId) : null,
    vinculoTipo: VINCULO_TIPOS.indexOf(l.vinculoTipo) >= 0 ? l.vinculoTipo : null,
    vinculoPapel: (l.vinculoPapel === 'origem' || l.vinculoPapel === 'espelho')
      ? l.vinculoPapel : null,
    vinculoControleId: CONTROLES.some(function (x) { return x.id === l.vinculoControleId; })
      ? l.vinculoControleId : null,
    vinculoBaixado: !!l.vinculoBaixado,
    vinculoBaixadoEm: l.vinculoBaixadoEm ? String(l.vinculoBaixadoEm) : null,
    baixaVinculoId: l.baixaVinculoId ? String(l.baixaVinculoId) : null
  };
}

function validarLancamento(st, l) {
  if (!dataValida(l.data)) return { ok: false, erro: 'Data inválida.' };
  if (!l.descricao) return { ok: false, erro: 'A descrição é obrigatória.' };
  if (!(l.valor > 0)) return { ok: false, erro: 'O valor precisa ser maior que zero.' };
  if (!buscarControle(st, l.controleId)) return { ok: false, erro: 'Controle não encontrado.' };
  var contas = mapaPorId(st.contas);
  var cats = mapaPorId(st.categorias);
  var ccs = mapaPorId(st.centrosCusto);
  if (!contas[l.contaId]) return { ok: false, erro: 'Conta não encontrada.' };
  if (!cats[l.categoriaId]) return { ok: false, erro: 'Categoria não encontrada.' };
  if (!ccs[l.centroCustoId]) return { ok: false, erro: 'Centro de custo não encontrado.' };
  /* Isolamento: conta, categoria e centro precisam ser do MESMO
   * controle do lançamento — nada de um controle usa cadastro de outro. */
  if (contas[l.contaId].controleId !== l.controleId) {
    return { ok: false, erro: 'A conta não pertence a este controle.' };
  }
  if (cats[l.categoriaId].controleId !== l.controleId) {
    return { ok: false, erro: 'A categoria não pertence a este controle.' };
  }
  if (ccs[l.centroCustoId].controleId !== l.controleId) {
    return { ok: false, erro: 'O centro de custo não pertence a este controle.' };
  }
  if (l.tipo === 'transferencia' && l.contaDestinoId) {
    if (!contas[l.contaDestinoId]) return { ok: false, erro: 'Conta de destino não encontrada.' };
    if (contas[l.contaDestinoId].controleId !== l.controleId) {
      return { ok: false, erro: 'Transferência com conta destino é dentro do mesmo controle; entre controles, use o vínculo.' };
    }
    if (l.contaDestinoId === l.contaId) {
      return { ok: false, erro: 'A conta de destino precisa ser diferente da de origem.' };
    }
  }
  if (l.vinculoId) {
    if (!l.vinculoTipo || !l.vinculoPapel || !l.vinculoControleId) {
      return { ok: false, erro: 'Vínculo incompleto (tipo, papel e outro controle são obrigatórios).' };
    }
    if (l.vinculoControleId === l.controleId) {
      return { ok: false, erro: 'Vínculo é sempre com OUTRO controle.' };
    }
  }
  return { ok: true };
}

function adicionarLancamento(st, dados) {
  var l = normalizarLancamento(dados);
  var chk = validarLancamento(st, l);
  if (!chk.ok) throw new Error(chk.erro);
  st.lancamentos.push(l);
  return l;
}

/* O par de um lançamento vinculado (o outro lado do vinculoId). */
function parDoLancamento(st, l) {
  if (!l || !l.vinculoId) return null;
  return st.lancamentos.find(function (x) {
    return x.vinculoId === l.vinculoId && x.id !== l.id;
  }) || null;
}

function atualizarLancamento(st, id, dados, atorId) {
  var i = st.lancamentos.findIndex(function (x) { return x.id === id; });
  if (i < 0) throw new Error('Lançamento não encontrado.');
  var antigo = st.lancamentos[i];
  var ator = atorId || dados.editadoPor || null;
  /* Campos de vínculo e de controle não mudam pela edição comum —
   * vínculo se cria e se baixa pelas funções próprias. */
  var l = normalizarLancamento(Object.assign({}, antigo, dados, {
    id: id,
    controleId: antigo.controleId,
    vinculoId: antigo.vinculoId,
    vinculoTipo: antigo.vinculoTipo,
    vinculoPapel: antigo.vinculoPapel,
    vinculoControleId: antigo.vinculoControleId,
    vinculoBaixado: antigo.vinculoBaixado,
    vinculoBaixadoEm: antigo.vinculoBaixadoEm,
    baixaVinculoId: antigo.baixaVinculoId,
    criadoPor: antigo.criadoPor,
    editadoPor: ator
  }));
  var chk = validarLancamento(st, l);
  if (!chk.ok) throw new Error(chk.erro);
  st.lancamentos[i] = l;
  /* Edição de um lado SINCRONIZA valor e data do par (e avisa quem
   * chamou devolvendo o par) — os dois lados nunca divergem calados.
   * A autoria da edição é carimbada nos dois lados. */
  var par = parDoLancamento(st, l);
  if (par && (par.valor !== l.valor || par.data !== l.data)) {
    par.valor = l.valor;
    par.data = l.data;
    if (ator) par.editadoPor = ator;
  }
  return { lancamento: l, par: par };
}

/* Um lançamento/vínculo está "baixado" quando o vínculo já foi
 * quitado (ou quando ele próprio é a baixa de um vínculo). */
function lancamentoBaixado(st, l) {
  if (!l) return false;
  if (l.vinculoBaixado || l.baixaVinculoId) return true;
  if (l.vinculoId) {
    var v = buscarVinculo(st, l.vinculoId);
    if (v && v.baixado) return true;
  }
  return false;
}

/* Fronteira conservadora (matriz Mestre × CFO): excluir lançamento
 * ou vínculo JÁ BAIXADO é só de mestre. Sem ator informado (uso
 * interno/testes antigos), não bloqueia. */
function exigirExclusao(st, l, atorId) {
  if (!atorId) return;
  if (lancamentoBaixado(st, l) && !pode(st, atorId, 'excluir-baixado')) {
    throw new Error('Lançamento/vínculo já baixado só pode ser excluído por um usuário mestre (Marcos ou Dilma).');
  }
}

/* Remove um lançamento. Se ele faz parte de um vínculo, remove o
 * vínculo INTEIRO (os dois lados e as baixas dele) e devolve o que foi
 * removido — par órfão silencioso não existe. */
function removerLancamento(st, id, atorId) {
  var l = st.lancamentos.find(function (x) { return x.id === id; });
  if (!l) throw new Error('Lançamento não encontrado.');
  exigirExclusao(st, l, atorId);
  var baixaDe = l.baixaVinculoId; // se este lançamento é baixa de outro vínculo
  var removidos;
  if (l.vinculoId) {
    removidos = removerVinculo(st, l.vinculoId);
  } else if (baixaDe) {
    removidos = removerVinculo(st, baixaDe, true);
  } else {
    st.lancamentos = st.lancamentos.filter(function (x) { return x.id !== id; });
    removidos = [l];
  }
  /* Se o que saiu era a baixa de um vínculo, o vínculo original
   * volta a ficar pendente — nunca baixado sem baixa. */
  if (baixaDe) reabrirVinculo(st, baixaDe);
  return removidos;
}

/* Remove todos os lançamentos de um vínculo (par + baixas ligadas).
 * Se `soBaixa` for true, remove só os lançamentos da baixa daquele
 * vínculo (usado ao excluir uma baixa). */
function removerVinculo(st, vinculoId, soBaixa, atorId) {
  if (atorId) {
    var alvo = st.lancamentos.find(function (x) { return x.vinculoId === vinculoId; });
    exigirExclusao(st, alvo, atorId);
  }
  var removidos = [];
  st.lancamentos = st.lancamentos.filter(function (x) {
    var ehDoVinculo = x.vinculoId === vinculoId && !soBaixa;
    var ehBaixa = x.baixaVinculoId === vinculoId;
    if (ehDoVinculo || ehBaixa) { removidos.push(x); return false; }
    return true;
  });
  if (!removidos.length) throw new Error('Vínculo não encontrado.');
  return removidos;
}

function reabrirVinculo(st, vinculoId) {
  st.lancamentos.forEach(function (x) {
    if (x.vinculoId === vinculoId) {
      x.vinculoBaixado = false;
      x.vinculoBaixadoEm = null;
      if (x.vinculoTipo === 'reembolso' && x.vinculoPapel === 'espelho' &&
          x.status === 'recebido') {
        x.status = 'previsto';
      }
    }
  });
}

/* Na importação: vínculo sem os dois lados perde os campos de vínculo
 * (vira lançamento comum do seu controle) em vez de quebrar o backup. */
function repararVinculosOrfaos(st) {
  var contagem = {};
  st.lancamentos.forEach(function (l) {
    if (l.vinculoId) contagem[l.vinculoId] = (contagem[l.vinculoId] || 0) + 1;
  });
  st.lancamentos.forEach(function (l) {
    if (l.vinculoId && contagem[l.vinculoId] < 2) {
      l.vinculoId = null; l.vinculoTipo = null; l.vinculoPapel = null;
      l.vinculoControleId = null; l.vinculoBaixado = false;
      l.vinculoBaixadoEm = null;
    }
    /* Baixa apontando para vínculo inexistente também é desemarrada. */
    if (l.baixaVinculoId && !contagem[l.baixaVinculoId]) l.baixaVinculoId = null;
  });
}

/* Status efetivo: previsto com data passada é exibido/contado como vencido. */
function statusEfetivo(l, hoje) {
  if (l.status === 'previsto' && l.data < (hoje || hojeISO())) return 'vencido';
  return l.status;
}

function realizado(l) { return l.status === 'pago' || l.status === 'recebido'; }
function previsto(l) { return l.status === 'previsto'; }

/* Classificação financeira — a regra da casa em uma função só:
 * receita/despesa exigem tipo entrada/saída E categoria não neutra.
 * Empréstimo e reembolso (categoria neutra ou tipo transferência) são
 * sempre neutros, mesmo se lançados como "entrada" por engano. */
function classificar(st, l) {
  if (l.status === 'cancelado') return 'neutro';
  if (l.tipo === 'transferencia') return 'neutro';
  var cat = mapaPorId(st.categorias)[l.categoriaId];
  if (!cat || cat.natureza === 'neutra') return 'neutro';
  if (l.tipo === 'entrada' && cat.natureza === 'receita') return 'receita';
  if (l.tipo === 'saida' && cat.natureza === 'despesa') return 'despesa';
  return 'neutro';
}

/* ============================== Vínculos entre controles ============================== */
/* Um vínculo é um PAR de lançamentos com o mesmo vinculoId, um em cada
 * controle, papéis 'origem' e 'espelho'. Os dois lados nascem juntos,
 * têm valor/data sincronizados na edição e são removidos juntos.
 *
 * Tipos:
 *  - 'reembolso': despesa do controle DONO paga com dinheiro de OUTRO
 *    controle. Origem = a despesa real (no dono); espelho = o
 *    "reembolso a receber" (transferência neutra no pagador, status
 *    previsto = pendente, recebido = baixado).
 *  - 'transferencia': dinheiro que sai de um controle e entra em outro
 *    (baixa de reembolso, pró-labore, dividendos, aporte). Nasce quitada.
 *  - 'emprestimo': transferência entre controles que nasce PENDENTE —
 *    quem recebeu deve a quem emprestou, até a baixa. Sempre neutro:
 *    empréstimo nunca é receita em nenhum dos lados.
 */

function parDoVinculo(st, vinculoId) {
  return st.lancamentos.filter(function (x) { return x.vinculoId === vinculoId; });
}

function buscarVinculo(st, vinculoId) {
  var par = parDoVinculo(st, vinculoId);
  if (par.length !== 2) return null;
  return {
    vinculoId: vinculoId,
    tipo: par[0].vinculoTipo,
    origem: par.find(function (x) { return x.vinculoPapel === 'origem'; }) || null,
    espelho: par.find(function (x) { return x.vinculoPapel === 'espelho'; }) || null,
    baixado: par.every(function (x) { return x.vinculoBaixado; })
  };
}

/* Despesa de um controle paga por outro → par de reembolso.
 * dados: campos do lançamento de despesa do DONO (data, descricao,
 * categoriaId, contaId de referência, fornecedor, forma, centroCustoId,
 * status, valor, obs) + controlePagadorId e contaPagadorId. */
function criarReembolso(st, dados) {
  var donoId = dados.controleId;
  var pagadorId = dados.controlePagadorId;
  if (!buscarControle(st, donoId)) throw new Error('Controle dono da despesa não encontrado.');
  if (!buscarControle(st, pagadorId)) throw new Error('Controle pagador não encontrado.');
  if (donoId === pagadorId) throw new Error('Reembolso vinculado exige dois controles diferentes.');
  var contaPagador = mapaPorId(st.contas)[dados.contaPagadorId] ||
    contaPadrao(st, pagadorId);
  if (!contaPagador || contaPagador.controleId !== pagadorId) {
    throw new Error('Conta do pagador não encontrada neste controle.');
  }
  var catEspelho = categoriaNeutra(st, pagadorId, 'Reembolsos');
  var ccEspelho = centroPadrao(st, pagadorId);
  if (!catEspelho || !ccEspelho) {
    throw new Error('O controle pagador não tem categoria neutra/centro de custo para o espelho.');
  }
  var vinculoId = uid('vinc');
  var origem = normalizarLancamento(Object.assign({}, dados, {
    controleId: donoId,
    vinculoId: vinculoId, vinculoTipo: 'reembolso',
    vinculoPapel: 'origem', vinculoControleId: pagadorId,
    vinculoBaixado: false, vinculoBaixadoEm: null, baixaVinculoId: null,
    criadoPor: dados.criadoPor || null, editadoPor: null
  }));
  delete origem.controlePagadorId; delete origem.contaPagadorId;
  var chk = validarLancamento(st, origem);
  if (!chk.ok) throw new Error(chk.erro);
  var espelho = normalizarLancamento({
    controleId: pagadorId,
    data: origem.data,
    tipo: 'transferencia',
    descricao: 'Reembolso a receber — ' + origem.descricao,
    categoriaId: catEspelho.id,
    contaId: contaPagador.id,
    contaDestinoId: null,
    fornecedor: origem.fornecedor,
    forma: origem.forma,
    centroCustoId: ccEspelho.id,
    recorrente: false,
    status: 'previsto',
    valor: origem.valor,
    obs: 'Espelho automático: despesa do controle ' + curtoControle(donoId) +
      ' paga por este controle. Baixe pelo Encontro de Contas quando for reembolsado.',
    criadoPor: dados.criadoPor || null, editadoPor: null,
    vinculoId: vinculoId, vinculoTipo: 'reembolso',
    vinculoPapel: 'espelho', vinculoControleId: donoId,
    vinculoBaixado: false, vinculoBaixadoEm: null, baixaVinculoId: null
  });
  chk = validarLancamento(st, espelho);
  if (!chk.ok) throw new Error(chk.erro);
  st.lancamentos.push(origem, espelho);
  return { vinculoId: vinculoId, origem: origem, espelho: espelho };
}

/* Transferência ou empréstimo entre controles (par de transferências
 * neutras realizadas): origem sai de uma conta de um controle
 * (status pago), espelho entra numa conta do outro (status recebido).
 * dados: { deControleId, deContaId, paraControleId, paraContaId, data,
 * descricao, forma, valor, obs, baixaVinculoId? } */
function criarTransferenciaEntreControles(st, tipo, dados) {
  if (VINCULO_TIPOS.indexOf(tipo) < 0 || tipo === 'reembolso') {
    throw new Error('Tipo de vínculo inválido para transferência entre controles.');
  }
  var deId = dados.deControleId, paraId = dados.paraControleId;
  if (!buscarControle(st, deId) || !buscarControle(st, paraId)) {
    throw new Error('Controle de origem/destino não encontrado.');
  }
  if (deId === paraId) throw new Error('Entre controles exige dois controles diferentes.');
  var contas = mapaPorId(st.contas);
  var deConta = contas[dados.deContaId] || contaPadrao(st, deId);
  var paraConta = contas[dados.paraContaId] || contaPadrao(st, paraId);
  if (!deConta || deConta.controleId !== deId) throw new Error('Conta de origem não encontrada neste controle.');
  if (!paraConta || paraConta.controleId !== paraId) throw new Error('Conta de destino não encontrada neste controle.');
  var nomeCat = tipo === 'emprestimo' ? 'Empréstimos e financiamentos'
    : 'Transferências entre contas';
  var catDe = categoriaNeutra(st, deId, nomeCat);
  var catPara = categoriaNeutra(st, paraId, nomeCat);
  var ccDe = centroPadrao(st, deId);
  var ccPara = centroPadrao(st, paraId);
  if (!catDe || !catPara || !ccDe || !ccPara) {
    throw new Error('Falta categoria neutra ou centro de custo em um dos controles.');
  }
  var vinculoId = uid('vinc');
  var quitado = tipo === 'transferencia';
  var base = {
    data: dados.data, tipo: 'transferencia',
    descricao: String(dados.descricao || '').trim(),
    fornecedor: '', forma: FORMAS.indexOf(dados.forma) >= 0 ? dados.forma : 'Transferência',
    recorrente: false, valor: round2(dados.valor),
    obs: String(dados.obs || '').trim(),
    criadoPor: dados.criadoPor || null, editadoPor: null,
    vinculoId: vinculoId, vinculoTipo: tipo,
    vinculoBaixado: quitado,
    vinculoBaixadoEm: quitado ? String(dados.data || '') : null,
    baixaVinculoId: dados.baixaVinculoId ? String(dados.baixaVinculoId) : null
  };
  var origem = normalizarLancamento(Object.assign({}, base, {
    controleId: deId, categoriaId: catDe.id, contaId: deConta.id,
    contaDestinoId: null, centroCustoId: ccDe.id, status: 'pago',
    vinculoPapel: 'origem', vinculoControleId: paraId
  }));
  var espelho = normalizarLancamento(Object.assign({}, base, {
    controleId: paraId, categoriaId: catPara.id, contaId: paraConta.id,
    contaDestinoId: null, centroCustoId: ccPara.id, status: 'recebido',
    vinculoPapel: 'espelho', vinculoControleId: deId
  }));
  var chk = validarLancamento(st, origem);
  if (!chk.ok) throw new Error(chk.erro);
  chk = validarLancamento(st, espelho);
  if (!chk.ok) throw new Error(chk.erro);
  st.lancamentos.push(origem, espelho);
  return { vinculoId: vinculoId, origem: origem, espelho: espelho };
}

/* Baixa de um vínculo pendente (reembolso ou empréstimo): o DEVEDOR
 * paga o CREDOR com uma transferência entre controles, e o par
 * original é marcado como baixado (o espelho do reembolso vira
 * 'recebido'). Nada vira receita em nenhum dos lados.
 *  - reembolso: devedor = dono da despesa (origem); credor = pagador (espelho).
 *  - empréstimo: devedor = quem recebeu (espelho); credor = quem emprestou (origem).
 * dados: { data, deContaId?, paraContaId?, forma? } */
function baixarVinculo(st, vinculoId, dados) {
  var v = buscarVinculo(st, vinculoId);
  if (!v || !v.origem || !v.espelho) throw new Error('Vínculo não encontrado.');
  if (v.tipo !== 'reembolso' && v.tipo !== 'emprestimo') {
    throw new Error('Só reembolso e empréstimo têm baixa (transferência já nasce quitada).');
  }
  if (v.baixado) throw new Error('Este vínculo já está baixado.');
  var d = dados || {};
  var data = d.data || hojeISO();
  if (!dataValida(data)) throw new Error('Data da baixa inválida.');
  var devedorId, credorId;
  if (v.tipo === 'reembolso') {
    devedorId = v.origem.controleId; credorId = v.espelho.controleId;
  } else {
    devedorId = v.espelho.controleId; credorId = v.origem.controleId;
  }
  var contas = mapaPorId(st.contas);
  var deConta = contas[d.deContaId] || contaPadrao(st, devedorId);
  var paraConta = contas[d.paraContaId] || contaPadrao(st, credorId);
  if (!deConta || deConta.controleId !== devedorId) throw new Error('Conta do devedor não encontrada.');
  if (!paraConta || paraConta.controleId !== credorId) throw new Error('Conta do credor não encontrada.');
  var baixa = criarTransferenciaEntreControles(st, 'transferencia', {
    deControleId: devedorId, deContaId: deConta.id,
    paraControleId: credorId, paraContaId: paraConta.id,
    data: data,
    descricao: 'Baixa de ' + (v.tipo === 'reembolso' ? 'reembolso' : 'empréstimo') +
      ' — ' + v.origem.descricao,
    forma: d.forma || 'Transferência',
    valor: v.origem.valor,
    obs: 'Baixa do vínculo ' + vinculoId + '.',
    baixaVinculoId: vinculoId,
    criadoPor: d.criadoPor || null
  });
  [v.origem, v.espelho].forEach(function (l) {
    l.vinculoBaixado = true;
    l.vinculoBaixadoEm = data;
    if (d.criadoPor) l.editadoPor = d.criadoPor;
  });
  if (v.tipo === 'reembolso') v.espelho.status = 'recebido';
  return baixa;
}

/* Quem deve a quem por um vínculo pendente (sem baixar):
 * devolve { devedorId, credorId, valor } ou null se já quitado. */
function dividaDoVinculo(st, vinculoId) {
  var v = buscarVinculo(st, vinculoId);
  if (!v || !v.origem || !v.espelho || v.baixado) return null;
  if (v.tipo === 'reembolso') {
    return { devedorId: v.origem.controleId, credorId: v.espelho.controleId, valor: v.origem.valor };
  }
  if (v.tipo === 'emprestimo') {
    return { devedorId: v.espelho.controleId, credorId: v.origem.controleId, valor: v.origem.valor };
  }
  return null;
}

/* Encontro de contas consolidado: saldos pendentes entre os pares de
 * controles (quem deve a quem), com o líquido por par. */
function encontroDeContas(st) {
  var vistos = {};
  var brutos = {}; // "devedor>credor" -> valor pendente
  var detalhes = [];
  st.lancamentos.forEach(function (l) {
    if (!l.vinculoId || vistos[l.vinculoId]) return;
    vistos[l.vinculoId] = true;
    var div = dividaDoVinculo(st, l.vinculoId);
    if (!div) return;
    var chave = div.devedorId + '>' + div.credorId;
    brutos[chave] = round2((brutos[chave] || 0) + div.valor);
    var vincDet = buscarVinculo(st, l.vinculoId);
    detalhes.push({
      vinculoId: l.vinculoId, tipo: l.vinculoTipo,
      devedorId: div.devedorId, credorId: div.credorId,
      valor: div.valor, data: l.data,
      descricao: vincDet && vincDet.origem ? vincDet.origem.descricao : l.descricao
    });
  });
  var pares = [];
  var combinacoes = [['czz', 'marcos'], ['czz', 'dilma'], ['marcos', 'dilma']];
  combinacoes.forEach(function (par) {
    var a = par[0], b = par[1];
    var aDeveB = brutos[a + '>' + b] || 0;
    var bDeveA = brutos[b + '>' + a] || 0;
    var liquido = round2(aDeveB - bDeveA);
    pares.push({
      a: a, b: b, aDeveB: aDeveB, bDeveA: bDeveA,
      devedorLiquido: liquido > 0 ? a : (liquido < 0 ? b : null),
      credorLiquido: liquido > 0 ? b : (liquido < 0 ? a : null),
      valorLiquido: Math.abs(liquido)
    });
  });
  return { pares: pares, pendentes: detalhes };
}

/* Todos os vínculos (para a tela de Encontro de Contas). */
function listarVinculos(st) {
  var vistos = {};
  var saida = [];
  st.lancamentos.forEach(function (l) {
    if (!l.vinculoId || vistos[l.vinculoId]) return;
    vistos[l.vinculoId] = true;
    var v = buscarVinculo(st, l.vinculoId);
    if (v && v.origem) {
      saida.push({
        vinculoId: l.vinculoId, tipo: v.tipo, baixado: v.baixado,
        baixadoEm: v.origem.vinculoBaixadoEm,
        valor: v.origem.valor, data: v.origem.data,
        descricao: v.origem.descricao,
        origemControleId: v.origem.controleId,
        espelhoControleId: v.espelho ? v.espelho.controleId : null
      });
    }
  });
  return saida.sort(function (a, b) { return a.data < b.data ? 1 : -1; });
}

/* ============================== Resumo e saldos ============================== */

/* Resumo mensal DE UM CONTROLE: só os lançamentos daquele controle
 * entram — total de um controle nunca vaza para outro. */
function resumoMensal(st, controleId, mesKey, hoje) {
  var r = {
    controleId: controleId, mes: mesKey,
    entradasRealizadas: 0, saidasRealizadas: 0, saldoRealizado: 0,
    entradasPrevistas: 0, saidasPrevistas: 0, saldoProjetado: 0,
    transferenciasRealizadas: 0, transferenciasPrevistas: 0,
    qtd: 0, vencidos: 0, maiorEntrada: 0, maiorSaida: 0
  };
  st.lancamentos.forEach(function (l) {
    if (l.controleId !== controleId) return;
    if (mesDe(l.data) !== mesKey || l.status === 'cancelado') return;
    r.qtd++;
    var classe = classificar(st, l);
    var ef = statusEfetivo(l, hoje);
    if (ef === 'vencido') r.vencidos++;
    if (realizado(l)) {
      if (classe === 'receita') {
        r.entradasRealizadas = round2(r.entradasRealizadas + l.valor);
        if (l.valor > r.maiorEntrada) r.maiorEntrada = l.valor;
      } else if (classe === 'despesa') {
        r.saidasRealizadas = round2(r.saidasRealizadas + l.valor);
        if (l.valor > r.maiorSaida) r.maiorSaida = l.valor;
      } else {
        r.transferenciasRealizadas = round2(r.transferenciasRealizadas + l.valor);
      }
    } else if (previsto(l)) {
      if (classe === 'receita') r.entradasPrevistas = round2(r.entradasPrevistas + l.valor);
      else if (classe === 'despesa') r.saidasPrevistas = round2(r.saidasPrevistas + l.valor);
      else r.transferenciasPrevistas = round2(r.transferenciasPrevistas + l.valor);
    }
  });
  r.saldoRealizado = round2(r.entradasRealizadas - r.saidasRealizadas);
  r.saldoProjetado = round2(r.saldoRealizado + r.entradasPrevistas - r.saidasPrevistas);
  return r;
}

/* Saldo realizado de uma conta até uma data (inclusive); sem data = tudo.
 * Regras de movimento:
 *  - receita soma, despesa subtrai (na conta do lançamento);
 *  - transferência DENTRO do controle (com conta destino) move entre contas;
 *  - despesa de REEMBOLSO vinculado (origem) NÃO mexe nas contas do
 *    dono — quem pagou foi o outro controle;
 *  - espelho de REEMBOLSO: o pagador adiantou o dinheiro — subtrai da
 *    conta dele quando a despesa de origem está realizada (a volta do
 *    dinheiro entra pela baixa, como transferência entre controles);
 *  - par de TRANSFERÊNCIA/EMPRÉSTIMO entre controles: origem subtrai
 *    da sua conta, espelho soma na sua — sempre neutro nos resumos. */
function saldoConta(st, contaId, ateData) {
  var conta = mapaPorId(st.contas)[contaId];
  if (!conta) throw new Error('Conta não encontrada.');
  var saldo = conta.saldoInicial;
  st.lancamentos.forEach(function (l) {
    if (l.status === 'cancelado') return;
    if (ateData && l.data > ateData) return;
    var classe = classificar(st, l);
    if (l.vinculoTipo === 'reembolso' && l.vinculoPapel === 'origem') {
      return; // despesa paga por outro controle: sem movimento nas contas do dono
    }
    if (l.vinculoTipo === 'reembolso' && l.vinculoPapel === 'espelho') {
      if (l.contaId !== contaId) return;
      var vinc = buscarVinculo(st, l.vinculoId);
      if (vinc && vinc.origem && realizado(vinc.origem)) saldo -= l.valor;
      return;
    }
    if (!realizado(l)) return;
    if (l.contaId === contaId) {
      if (classe === 'receita') saldo += l.valor;
      else if (classe === 'despesa') saldo -= l.valor;
      else if (l.tipo === 'transferencia') {
        if (l.contaDestinoId) saldo -= l.valor;
        else if (l.vinculoPapel === 'origem') saldo -= l.valor;
        else if (l.vinculoPapel === 'espelho') saldo += l.valor;
      }
    }
    if (l.tipo === 'transferencia' && l.contaDestinoId === contaId) saldo += l.valor;
  });
  return round2(saldo);
}

function listarVencidos(st, hoje, controleId) {
  return st.lancamentos.filter(function (l) {
    if (controleId && l.controleId !== controleId) return false;
    return statusEfetivo(l, hoje) === 'vencido';
  }).sort(function (a, b) { return a.data < b.data ? -1 : 1; });
}

function ultimosLancamentos(st, n, controleId) {
  return st.lancamentos.filter(function (l) {
    return !controleId || l.controleId === controleId;
  }).slice().sort(function (a, b) {
    return a.data === b.data
      ? (a.id < b.id ? 1 : -1)
      : (a.data < b.data ? 1 : -1);
  }).slice(0, n || 8);
}

function filtrarLancamentos(st, filtros) {
  var f = filtros || {};
  return st.lancamentos.filter(function (l) {
    if (f.controleId && l.controleId !== f.controleId) return false;
    if (f.mes && mesDe(l.data) !== f.mes) return false;
    if (f.tipo && l.tipo !== f.tipo) return false;
    if (f.status && statusEfetivo(l, f.hoje) !== f.status) return false;
    if (f.busca) {
      var alvo = (l.descricao + ' ' + l.fornecedor + ' ' + l.obs).toLowerCase();
      if (alvo.indexOf(String(f.busca).toLowerCase()) < 0) return false;
    }
    return true;
  }).sort(function (a, b) { return a.data < b.data ? -1 : (a.data > b.data ? 1 : 0); });
}

/* ============================== CSV (por controle) ============================== */

function csvCelula(v) {
  var s = String(v == null ? '' : v);
  if (/[";\n]/.test(s)) return '"' + s.replace(/"/g, '""') + '"';
  return s;
}

function exportarCSV(st, controleId) {
  var contas = mapaPorId(st.contas);
  var cats = mapaPorId(st.categorias);
  var ccs = mapaPorId(st.centrosCusto);
  var cab = ['Data', 'Tipo', 'Descrição', 'Categoria', 'Conta', 'Conta destino',
    'Fornecedor / Cliente', 'Forma de pagamento', 'Centro de custo',
    'Recorrente?', 'Status', 'Valor', 'Comprovante', 'Lançado por', 'Editado por'];
  var linhas = [cab.join(';')];
  filtrarLancamentos(st, { controleId: controleId }).forEach(function (l) {
    linhas.push([
      fmtData(l.data),
      { entrada: 'Entrada', saida: 'Saída', transferencia: 'Transferência' }[l.tipo],
      l.descricao,
      cats[l.categoriaId] ? cats[l.categoriaId].nome : '',
      contas[l.contaId] ? contas[l.contaId].nome : '',
      l.contaDestinoId && contas[l.contaDestinoId] ? contas[l.contaDestinoId].nome : '',
      l.fornecedor,
      l.forma,
      ccs[l.centroCustoId] ? ccs[l.centroCustoId].nome : '',
      l.recorrente ? 'Sim' : 'Não',
      statusEfetivo(l),
      String(l.valor.toFixed(2)).replace('.', ','),
      l.comprovante || '',
      l.criadoPor ? nomeUsuario(st, l.criadoPor) : '',
      l.editadoPor ? nomeUsuario(st, l.editadoPor) : ''
    ].map(csvCelula).join(';'));
  });
  return '﻿' + linhas.join('\r\n');
}

/* ============================== Interface (navegador) ============================== */

var S = null;              // estado carregado
var UI = {                 // estado só da tela
  aba: 'dashboard',
  controleId: 'czz',
  mes: mesDe(hojeISO()),
  usuarioEscolhido: 'marcos',
  editandoLanc: null,
  filtros: { tipo: '', status: '', busca: '' },
  editandoCadastro: null   // { tipo: 'conta'|'categoria'|'centro', id }
};

function el(id) { return document.getElementById(id); }

function baixarArquivo(nome, conteudo, mime) {
  var blob = new Blob([conteudo], { type: mime || 'text/plain;charset=utf-8' });
  var a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = nome;
  document.body.appendChild(a);
  a.click();
  setTimeout(function () {
    URL.revokeObjectURL(a.href);
    a.remove();
  }, 300);
}

function rotuloTipo(t) {
  return { entrada: 'Entrada', saida: 'Saída', transferencia: 'Transferência' }[t] || t;
}
function rotuloStatus(s) {
  return { pago: 'Pago', recebido: 'Recebido', previsto: 'Previsto',
    vencido: 'Vencido', cancelado: 'Cancelado' }[s] || s;
}
function rotuloVinculoTipo(t) {
  return { reembolso: 'Reembolso', transferencia: 'Transferência entre controles',
    emprestimo: 'Empréstimo entre controles' }[t] || t;
}

/* ---------- Login / primeiro acesso ---------- */

function renderLogin() {
  el('login-screen').hidden = false;
  el('app-screen').hidden = true;
  if (MODO_REMOTO) { renderLoginRemoto(); return; }
  var cards = S.usuarios.map(function (u) {
    var sel = UI.usuarioEscolhido === u.id ? ' selected' : '';
    var papel = papelUsuario(S, u.id) === 'mestre' ? 'Mestre' : 'CFO — lançamento e organização';
    var sub = (usuarioTemSenha(S, u.id) ? 'Senha definida' : 'Primeiro acesso — sem senha') +
      ' · ' + papel;
    return '<button type="button" class="user-card' + sel + '" data-user="' + u.id + '">' +
      '<strong>' + esc(u.nome) + '</strong><span>' + sub + '</span></button>';
  }).join('');
  el('login-users').innerHTML = cards;
  var u = buscarUsuario(S, UI.usuarioEscolhido);
  var primeiro = !usuarioTemSenha(S, u.id);
  el('login-titulo').textContent = primeiro
    ? 'Primeiro acesso de ' + u.nome
    : 'Entrar como ' + u.nome;
  el('login-ajuda').textContent = primeiro
    ? 'Defina a senha deste usuário. Ela fica guardada só neste navegador, como hash — nunca em texto, nunca no código.'
    : 'Digite a senha definida neste navegador.';
  el('login-confirm-wrap').hidden = !primeiro;
  el('login-btn').textContent = primeiro ? 'Definir senha e entrar' : 'Entrar';
  el('login-erro').hidden = true;
  Array.prototype.forEach.call(
    document.querySelectorAll('.user-card'),
    function (b) {
      b.addEventListener('click', function () {
        UI.usuarioEscolhido = b.getAttribute('data-user');
        el('login-senha').value = '';
        el('login-confirm').value = '';
        renderLogin();
      });
    });
}

/* Login no modo remoto: e-mail/senha do Supabase Auth; o perfil
 * (usuário do app + papel) vem da tabela perfis. */
function renderLoginRemoto() {
  el('login-users').innerHTML =
    '<label class="campo"><span>E-mail (Supabase)</span>' +
    '<input type="email" id="login-email" autocomplete="username"></label>';
  el('login-titulo').textContent = 'Entrar — CZZ Financeiro (Supabase)';
  el('login-ajuda').textContent =
    'Modo conectado: os dados ficam no Supabase e o acesso é pelo e-mail/senha ' +
    'criados no painel. Mestres: Marcos e Dilma. CFO (agentes): Alia e Mia.';
  /* Restos do MODO LOCAL fora da tela conectada: o texto de "escolha o
   * usuário e use a senha deste navegador", a caixa de privacidade do
   * localStorage e o campo de confirmar senha (só existe no primeiro
   * acesso local). O confirmar é um label.campo — e o CSS .campo tem
   * display:block, que vence o atributo hidden; por isso ele some
   * também pelo estilo inline. No modo local nada disto é tocado. */
  el('login-intro').hidden = true;
  el('login-privacidade').hidden = true;
  el('login-confirm-wrap').hidden = true;
  el('login-confirm-wrap').style.display = 'none';
  el('login-btn').textContent = 'Entrar';
  el('login-erro').hidden = true;
}

async function acaoLoginRemoto() {
  var email = (el('login-email') || {}).value || '';
  var senha = el('login-senha').value;
  try {
    await window.CZZSupabase.entrar(email, senha);
    var perfil = await window.CZZSupabase.meuPerfil();
    if (!perfil) {
      throw new Error('Este login não tem perfil no app (falta o registro na tabela perfis). Avise a Alia.');
    }
    var base = estadoInicial();
    S = await window.CZZSupabase.baixarEstado(base.usuarios, base.controles);
    S.sessao = perfil.usuario_id;
    UI.usuarioEscolhido = perfil.usuario_id;
    salvarEstado(S);
    el('login-senha').value = '';
    renderApp();
    atualizarSyncStatus(true);
  } catch (e) {
    var erro = el('login-erro');
    erro.textContent = 'Não foi possível entrar: ' + e.message;
    erro.hidden = false;
  }
}

async function acaoLogin() {
  if (MODO_REMOTO) { acaoLoginRemoto(); return; }
  var u = buscarUsuario(S, UI.usuarioEscolhido);
  var senha = el('login-senha').value;
  try {
    if (!usuarioTemSenha(S, u.id)) {
      await definirSenha(S, u.id, senha, el('login-confirm').value);
      S.sessao = u.id;
    } else {
      await login(S, u.id, senha);
    }
    salvarEstado(S);
    el('login-senha').value = '';
    el('login-confirm').value = '';
    renderApp();
  } catch (e) {
    var erro = el('login-erro');
    erro.textContent = e.message;
    erro.hidden = false;
  }
}

/* ---------- App ---------- */

function renderApp() {
  el('login-screen').hidden = true;
  el('app-screen').hidden = false;
  var u = buscarUsuario(S, S.sessao);
  el('sessao-nome').textContent = u ? u.nome : '';
  UI.controleId = S.controleAtual || 'czz';
  Array.prototype.forEach.call(document.querySelectorAll('.controle-btn'), function (b) {
    b.classList.toggle('active', b.getAttribute('data-controle') === UI.controleId);
  });
  Array.prototype.forEach.call(document.querySelectorAll('.tab'), function (b) {
    b.classList.toggle('active', b.getAttribute('data-aba') === UI.aba);
  });
  el('view-dashboard').hidden = UI.aba !== 'dashboard';
  el('view-lancamentos').hidden = UI.aba !== 'lancamentos';
  el('view-encontro').hidden = UI.aba !== 'encontro';
  el('view-fechamento').hidden = UI.aba !== 'fechamento';
  el('view-cadastros').hidden = UI.aba !== 'cadastros';
  el('view-backup').hidden = UI.aba !== 'backup';
  if (UI.aba === 'backup') atualizarMedidorArmazenamento();
  if (UI.aba === 'dashboard') renderDashboard();
  if (UI.aba === 'lancamentos') renderLancamentos();
  if (UI.aba === 'encontro') renderEncontro();
  if (UI.aba === 'fechamento') renderFechamento();
  if (UI.aba === 'cadastros') renderCadastros();
}

/* ---------- Fechamento do mês (fluxo de hoje, passo 6) ---------- */
/* Totais conferidos do mês do controle + pendências, para a agente
 * CFO fechar e resumir ao mestre: realizados × previstos separados,
 * vencidos e a vencer, e os vínculos pendentes que tocam o controle. */
function renderFechamento() {
  var cid = UI.controleId;
  var hoje = hojeISO();
  var r = resumoMensal(S, cid, UI.mes, hoje);
  var doMes = filtrarLancamentos(S, { controleId: cid, mes: UI.mes });
  var vencidos = doMes.filter(function (l) { return statusEfetivo(l, hoje) === 'vencido'; });
  var aVencer = doMes.filter(function (l) {
    return l.status === 'previsto' && l.data >= hoje;
  });
  var enc = encontroDeContas(S);
  var pendVinc = enc.pendentes.filter(function (p) {
    return p.devedorId === cid || p.credorId === cid;
  });
  function listaPend(lista, vazio) {
    if (!lista.length) return '<p class="muted">' + vazio + '</p>';
    return '<ul class="vencidos">' + lista.map(function (l) {
      return '<li>' + fmtData(l.data) + ' · ' + esc(l.descricao) + ' — <strong>' +
        fmtBRL(l.valor) + '</strong> <span class="tag tag-' + statusEfetivo(l, hoje) + '">' +
        rotuloStatus(statusEfetivo(l, hoje)) + '</span></li>';
    }).join('') + '</ul>';
  }
  el('view-fechamento').innerHTML =
    '<div class="mes-nav">' +
      '<button type="button" class="btn-secondary" id="f-mes-ant">← Mês anterior</button>' +
      '<h2>Fechamento · ' + esc(nomeControle(cid)) + ' · ' + esc(nomeMes(UI.mes)) + '</h2>' +
      '<button type="button" class="btn-secondary" id="f-mes-prox">Próximo mês →</button>' +
    '</div>' +
    '<div class="cards">' +
      cartao('Entradas realizadas', r.entradasRealizadas, 'ok') +
      cartao('Saídas realizadas', r.saidasRealizadas, 'saida') +
      cartao('Saldo realizado', r.saldoRealizado, r.saldoRealizado < 0 ? 'neg' : 'ok') +
      cartao('Entradas previstas', r.entradasPrevistas) +
      cartao('Saídas previstas', r.saidasPrevistas) +
      cartao('Saldo projetado', r.saldoProjetado, r.saldoProjetado < 0 ? 'neg' : '') +
    '</div>' +
    '<p class="muted">' + r.qtd + ' lançamentos no mês · ' +
      'Transferências realizadas (neutras): ' + fmtBRL(r.transferenciasRealizadas) +
      ' · previstas: ' + fmtBRL(r.transferenciasPrevistas) + '.</p>' +
    '<h3>Vencidos (' + vencidos.length + ') — radar da agente</h3>' +
    listaPend(vencidos, 'Nenhum vencido neste mês. ✔') +
    '<h3>A vencer neste mês (' + aVencer.length + ')</h3>' +
    listaPend(aVencer, 'Nada a vencer neste mês.') +
    '<h3>Vínculos pendentes deste controle (' + pendVinc.length + ')</h3>' +
    (pendVinc.length
      ? '<ul class="vencidos">' + pendVinc.map(function (p) {
          return '<li>' + esc(rotuloVinculoTipo(p.tipo)) + ' · ' + esc(p.descricao) +
            ' — <strong>' + esc(curtoControle(p.devedorId)) + '</strong> deve <strong>' +
            fmtBRL(p.valor) + '</strong> a <strong>' + esc(curtoControle(p.credorId)) +
            '</strong> (baixa na aba Encontro de Contas)</li>';
        }).join('') + '</ul>'
      : '<p class="muted">Nenhum vínculo pendente tocando este controle. ✔</p>') +
    '<p class="warn">Fechamento: confira os totais acima contra os comprovantes ' +
      'arquivados antes de resumir o mês ao mestre. Baixa só com o fato confirmado ' +
      '(pagamento feito/comprovante) — nunca por presunção.</p>';
  el('f-mes-ant').addEventListener('click', function () { UI.mes = somarMes(UI.mes, -1); renderFechamento(); });
  el('f-mes-prox').addEventListener('click', function () { UI.mes = somarMes(UI.mes, 1); renderFechamento(); });
}

function cartao(rotulo, valor, classe) {
  return '<div class="card ' + (classe || '') + '"><span>' + rotulo +
    '</span><strong>' + fmtBRL(valor) + '</strong></div>';
}

function renderDashboard() {
  var cid = UI.controleId;
  var r = resumoMensal(S, cid, UI.mes);
  var contasHtml = contasDoControle(S, cid).filter(function (c) { return c.ativa; })
    .map(function (c) {
      return '<div class="conta-row"><span>' + esc(c.nome) +
        '</span><strong>' + fmtBRL(saldoConta(S, c.id)) + '</strong></div>';
    }).join('') || '<p class="muted">Nenhuma conta ativa.</p>';
  var venc = listarVencidos(S, hojeISO(), cid);
  var vencHtml = venc.length
    ? '<ul class="vencidos">' + venc.map(function (l) {
        return '<li><span class="tag tag-vencido">Vencido</span> ' + fmtData(l.data) +
          ' · ' + esc(l.descricao) + ' — <strong>' + fmtBRL(l.valor) + '</strong></li>';
      }).join('') + '</ul>'
    : '<p class="muted">Nenhum lançamento vencido. ✔</p>';
  var cats = mapaPorId(S.categorias);
  var contas = mapaPorId(S.contas);
  var ult = ultimosLancamentos(S, 8, cid).map(function (l) {
    return linhaLancamento(l, cats, contas, false);
  }).join('');
  /* Pendências deste controle no encontro de contas. */
  var enc = encontroDeContas(S);
  var aReceber = 0, aPagar = 0;
  enc.pendentes.forEach(function (p) {
    if (p.credorId === cid) aReceber = round2(aReceber + p.valor);
    if (p.devedorId === cid) aPagar = round2(aPagar + p.valor);
  });
  el('view-dashboard').innerHTML =
    '<div class="mes-nav">' +
      '<button type="button" class="btn-secondary" id="mes-ant">← Mês anterior</button>' +
      '<h2>' + esc(nomeControle(cid)) + ' · ' + esc(nomeMes(UI.mes)) + '</h2>' +
      '<button type="button" class="btn-secondary" id="mes-prox">Próximo mês →</button>' +
    '</div>' +
    '<div class="cards">' +
      cartao('Entradas realizadas', r.entradasRealizadas, 'ok') +
      cartao('Saídas realizadas', r.saidasRealizadas, 'saida') +
      cartao('Saldo realizado', r.saldoRealizado, r.saldoRealizado < 0 ? 'neg' : 'ok') +
      cartao('Entradas previstas', r.entradasPrevistas) +
      cartao('Saídas previstas', r.saidasPrevistas) +
      cartao('Saldo projetado', r.saldoProjetado, r.saldoProjetado < 0 ? 'neg' : '') +
    '</div>' +
    '<p class="muted">Realizado = Pago/Recebido · Previsto = Previsto/Vencido · ' +
      'Transferências (empréstimos, reembolsos) não entram em receita nem despesa: ' +
      fmtBRL(r.transferenciasRealizadas) + ' realizadas no mês neste controle.</p>' +
    '<div class="cards">' +
      cartao('A receber de outros controles', aReceber, 'ok') +
      cartao('A pagar a outros controles', aPagar, aPagar > 0 ? 'saida' : '') +
    '</div>' +
    '<p class="muted">Encontro de contas: valores pendentes entre os controles ' +
      '(reembolsos e empréstimos). Detalhes e baixas na aba Encontro de Contas.</p>' +
    '<div class="cols">' +
      '<section><h3>Saldo por conta (realizado)</h3>' + contasHtml + '</section>' +
      '<section><h3>Vencidos (' + venc.length + ')</h3>' + vencHtml + '</section>' +
    '</div>' +
    '<h3>Últimos lançamentos deste controle</h3>' +
    '<table class="grid"><thead><tr><th>Data</th><th>Descrição</th><th>Categoria</th>' +
    '<th>Conta</th><th>Status</th><th class="num">Valor</th></tr></thead><tbody>' +
    (ult || '<tr><td colspan="6" class="muted">Nenhum lançamento ainda neste controle. Cadastre o primeiro na aba Lançamentos.</td></tr>') +
    '</tbody></table>';
  el('mes-ant').addEventListener('click', function () {
    UI.mes = somarMes(UI.mes, -1); renderDashboard();
  });
  el('mes-prox').addEventListener('click', function () {
    UI.mes = somarMes(UI.mes, 1); renderDashboard();
  });
}

function sinalValor(st, l) {
  var classe = classificar(st, l);
  if (classe === 'receita') return '+ ' + fmtBRL(l.valor);
  if (classe === 'despesa') return '− ' + fmtBRL(l.valor);
  return fmtBRL(l.valor);
}

function seloVinculo(l) {
  if (!l.vinculoId) return '';
  var outro = curtoControle(l.vinculoControleId);
  var txt = rotuloVinculoTipo(l.vinculoTipo) + ' ↔ ' + outro +
    (l.vinculoBaixado ? ' · baixado' : ' · pendente');
  return '<br><span class="tag tag-vinculo">' + esc(txt) + '</span>';
}

function seloAutoria(l) {
  if (!l.criadoPor && !l.editadoPor) return '';
  var txt = '';
  if (l.criadoPor) txt = 'Lançado por ' + nomeUsuario(S, l.criadoPor);
  if (l.editadoPor && l.editadoPor !== l.criadoPor) {
    txt += (txt ? ' · ' : '') + 'Editado por ' + nomeUsuario(S, l.editadoPor);
  }
  var comp = l.comprovante
    ? ' · <a href="' + esc(l.comprovante) + '" target="_blank" rel="noopener">comprovante</a>'
    : '';
  return '<br><span class="muted">' + esc(txt) + '</span>' + comp;
}

function linhaLancamento(l, cats, contas, comAcoes) {
  var ef = statusEfetivo(l);
  var html = '<tr>' +
    '<td>' + fmtData(l.data) + '</td>' +
    '<td>' + esc(l.descricao) +
      (l.fornecedor ? '<br><span class="muted">' + esc(l.fornecedor) + '</span>' : '') +
      seloVinculo(l) + seloAutoria(l) + '</td>' +
    '<td>' + esc(cats[l.categoriaId] ? cats[l.categoriaId].nome : '—') + '</td>' +
    '<td>' + esc(contas[l.contaId] ? contas[l.contaId].nome : '—') + '</td>' +
    '<td><span class="tag tag-' + ef + '">' + rotuloStatus(ef) + '</span></td>' +
    '<td class="num">' + sinalValor(S, l) + '</td>';
  if (comAcoes) {
    html += '<td class="acoes">' +
      '<button type="button" class="btn-mini" data-edit="' + l.id + '">Editar</button> ' +
      '<button type="button" class="btn-mini danger" data-del="' + l.id + '">Excluir</button></td>';
  }
  return html + '</tr>';
}

/* ---------- Lançamentos ---------- */

function opcoes(lista, selecionado, incluirInativas) {
  return lista.filter(function (x) { return incluirInativas || x.ativa; })
    .map(function (x) {
      return '<option value="' + x.id + '"' +
        (x.id === selecionado ? ' selected' : '') + '>' + esc(x.nome) + '</option>';
    }).join('');
}

function renderLancamentos() {
  var cid = UI.controleId;
  var cats = mapaPorId(S.categorias);
  var contas = mapaPorId(S.contas);
  var lista = filtrarLancamentos(S, {
    controleId: cid, mes: UI.mes, tipo: UI.filtros.tipo,
    status: UI.filtros.status, busca: UI.filtros.busca
  });
  var editando = UI.editandoLanc
    ? S.lancamentos.find(function (x) { return x.id === UI.editandoLanc; })
    : null;
  var v = editando || {
    data: hojeISO(), tipo: 'saida', descricao: '', categoriaId: '',
    contaId: '', contaDestinoId: null, fornecedor: '', forma: 'Pix',
    centroCustoId: '', recorrente: false, status: 'previsto', valor: '', obs: '',
    comprovante: ''
  };
  var outrosControles = CONTROLES.filter(function (c) { return c.id !== cid; });
  var form =
    '<form id="form-lanc" class="pj-form">' +
    '<h3>' + (editando ? 'Editar lançamento' : 'Novo lançamento') + ' · ' + esc(curtoControle(cid)) + '</h3>' +
    (editando && editando.vinculoId
      ? '<p class="warn">Lançamento vinculado ao controle ' +
        esc(curtoControle(editando.vinculoControleId)) + ' (' +
        esc(rotuloVinculoTipo(editando.vinculoTipo)) + '). Alterações de valor e data ' +
        'valem para os dois lados do vínculo.</p>' : '') +
    '<div class="form-grid">' +
    campo('Data', '<input type="date" id="f-data" required value="' + esc(v.data) + '">') +
    campo('Tipo', '<select id="f-tipo">' + TIPOS.map(function (t) {
      return '<option value="' + t + '"' + (v.tipo === t ? ' selected' : '') + '>' +
        rotuloTipo(t) + '</option>';
    }).join('') + '</select>') +
    campo('Descrição', '<input type="text" id="f-descricao" required value="' + esc(v.descricao) + '">') +
    campo('Categoria', '<select id="f-categoria">' + opcoes(categoriasDoControle(S, cid), v.categoriaId, !!editando) + '</select>') +
    campo('Conta', '<select id="f-conta">' + opcoes(contasDoControle(S, cid), v.contaId, !!editando) + '</select>') +
    campo('Conta destino (transferência no mesmo controle)', '<select id="f-destino"><option value="">—</option>' +
      opcoes(contasDoControle(S, cid), v.contaDestinoId, !!editando) + '</select>') +
    campo('Fornecedor / Cliente', '<input type="text" id="f-fornecedor" value="' + esc(v.fornecedor) + '">') +
    campo('Forma de pagamento', '<select id="f-forma">' + FORMAS.map(function (f) {
      return '<option' + (v.forma === f ? ' selected' : '') + '>' + f + '</option>';
    }).join('') + '</select>') +
    campo('Centro de custo', '<select id="f-centro">' + opcoes(centrosDoControle(S, cid), v.centroCustoId, !!editando) + '</select>') +
    campo('Status', '<select id="f-status">' + STATUS_LISTA.map(function (s) {
      return '<option value="' + s + '"' + (v.status === s ? ' selected' : '') + '>' +
        rotuloStatus(s) + '</option>';
    }).join('') + '</select>') +
    campo('Valor (R$)', '<input type="number" id="f-valor" step="0.01" min="0.01" required value="' +
      (v.valor === '' ? '' : v.valor) + '">') +
    campo('Recorrente?', '<label class="check"><input type="checkbox" id="f-recorrente"' +
      (v.recorrente ? ' checked' : '') + '> Sim, se repete</label>') +
    campo('Observações', '<input type="text" id="f-obs" value="' + esc(v.obs) + '">') +
    campo('Comprovante (link do Drive)', '<input type="url" id="f-comprovante" placeholder="https://drive.google.com/…" value="' + esc(v.comprovante || '') + '">') +
    '</div>' +
    (editando ? '' :
      '<div class="form-grid">' +
      campo('Despesa paga por OUTRO controle? (gera reembolso a receber lá)',
        '<select id="f-pagopor"><option value="">Não — paga por este controle</option>' +
        outrosControles.map(function (c) {
          return '<option value="' + c.id + '">Sim — paga pelo controle ' + esc(c.curto) + '</option>';
        }).join('') + '</select>') +
      campo('Conta do outro controle que pagou', '<select id="f-contapagador"></select>') +
      '</div>') +
    '<p id="form-erro" class="error" hidden></p>' +
    '<p><button type="submit" class="btn-primary">' +
      (editando ? 'Salvar alterações' : 'Lançar') + '</button>' +
      (editando ? ' <button type="button" class="btn-secondary" id="f-cancelar">Cancelar edição</button>' : '') +
    '</p></form>';

  el('view-lancamentos').innerHTML =
    '<div class="mes-nav">' +
      '<button type="button" class="btn-secondary" id="l-mes-ant">←</button>' +
      '<h2>Lançamentos · ' + esc(nomeControle(cid)) + ' · ' + esc(nomeMes(UI.mes)) + '</h2>' +
      '<button type="button" class="btn-secondary" id="l-mes-prox">→</button>' +
    '</div>' +
    '<div class="filtros">' +
      '<select id="flt-tipo"><option value="">Tipo: todos</option>' + TIPOS.map(function (t) {
        return '<option value="' + t + '"' + (UI.filtros.tipo === t ? ' selected' : '') + '>' +
          rotuloTipo(t) + '</option>';
      }).join('') + '</select>' +
      '<select id="flt-status"><option value="">Status: todos</option>' +
        ['pago', 'recebido', 'previsto', 'vencido', 'cancelado'].map(function (s) {
          return '<option value="' + s + '"' + (UI.filtros.status === s ? ' selected' : '') + '>' +
            rotuloStatus(s) + '</option>';
        }).join('') + '</select>' +
      '<input type="search" id="flt-busca" placeholder="Buscar descrição/fornecedor" value="' +
        esc(UI.filtros.busca) + '">' +
    '</div>' +
    form +
    '<table class="grid"><thead><tr><th>Data</th><th>Descrição</th><th>Categoria</th>' +
    '<th>Conta</th><th>Status</th><th class="num">Valor</th><th></th></tr></thead><tbody>' +
    (lista.map(function (l) { return linhaLancamento(l, cats, contas, true); }).join('') ||
      '<tr><td colspan="7" class="muted">Nenhum lançamento neste filtro.</td></tr>') +
    '</tbody></table>';

  el('l-mes-ant').addEventListener('click', function () { UI.mes = somarMes(UI.mes, -1); renderLancamentos(); });
  el('l-mes-prox').addEventListener('click', function () { UI.mes = somarMes(UI.mes, 1); renderLancamentos(); });
  el('flt-tipo').addEventListener('change', function () { UI.filtros.tipo = this.value; renderLancamentos(); });
  el('flt-status').addEventListener('change', function () { UI.filtros.status = this.value; renderLancamentos(); });
  el('flt-busca').addEventListener('input', function () {
    UI.filtros.busca = this.value;
    clearTimeout(this._t);
    this._t = setTimeout(renderLancamentos, 250);
  });
  var pagoPor = el('f-pagopor');
  if (pagoPor) {
    var encherContasPagador = function () {
      var outro = pagoPor.value;
      el('f-contapagador').innerHTML = outro
        ? opcoes(contasDoControle(S, outro), '', false)
        : '';
    };
    pagoPor.addEventListener('change', encherContasPagador);
    encherContasPagador();
  }
  el('form-lanc').addEventListener('submit', function (ev) {
    ev.preventDefault();
    var dados = {
      controleId: cid,
      data: el('f-data').value,
      tipo: el('f-tipo').value,
      descricao: el('f-descricao').value,
      categoriaId: el('f-categoria').value,
      contaId: el('f-conta').value,
      contaDestinoId: el('f-destino').value || null,
      fornecedor: el('f-fornecedor').value,
      forma: el('f-forma').value,
      centroCustoId: el('f-centro').value,
      recorrente: el('f-recorrente').checked,
      status: el('f-status').value,
      valor: Number(el('f-valor').value),
      obs: el('f-obs').value,
      comprovante: el('f-comprovante').value,
      criadoPor: S.sessao
    };
    try {
      if (UI.editandoLanc) {
        var res = atualizarLancamento(S, UI.editandoLanc, dados, S.sessao);
        if (res.par) {
          alert('Lançamento atualizado. O par vinculado no controle ' +
            curtoControle(res.par.controleId) + ' foi sincronizado (valor e data).');
        }
      } else if (pagoPor && pagoPor.value && dados.tipo === 'saida') {
        criarReembolso(S, Object.assign({}, dados, {
          controlePagadorId: pagoPor.value,
          contaPagadorId: el('f-contapagador').value || null
        }));
      } else {
        adicionarLancamento(S, dados);
      }
      UI.editandoLanc = null;
      salvarEstado(S);
      renderLancamentos();
    } catch (e) {
      var erro = el('form-erro');
      erro.textContent = e.message;
      erro.hidden = false;
    }
  });
  var canc = el('f-cancelar');
  if (canc) canc.addEventListener('click', function () { UI.editandoLanc = null; renderLancamentos(); });
  Array.prototype.forEach.call(document.querySelectorAll('[data-edit]'), function (b) {
    b.addEventListener('click', function () {
      var l = S.lancamentos.find(function (x) { return x.id === b.getAttribute('data-edit'); });
      if (l && l.controleId !== UI.controleId) trocarControle(l.controleId);
      UI.editandoLanc = b.getAttribute('data-edit');
      renderLancamentos();
      window.scrollTo(0, 0);
    });
  });
  Array.prototype.forEach.call(document.querySelectorAll('[data-del]'), function (b) {
    b.addEventListener('click', function () {
      var l = S.lancamentos.find(function (x) { return x.id === b.getAttribute('data-del'); });
      var aviso = l && l.vinculoId
        ? 'Este lançamento faz parte de um vínculo com o controle ' +
          curtoControle(l.vinculoControleId) + '. Excluir apaga OS DOIS lados do vínculo (e as baixas dele). Continuar?'
        : 'Excluir este lançamento?';
      if (!confirm(aviso)) return;
      try {
        removerLancamento(S, b.getAttribute('data-del'), S.sessao);
      } catch (e) { alert(e.message); return; }
      if (UI.editandoLanc === b.getAttribute('data-del')) UI.editandoLanc = null;
      salvarEstado(S);
      renderLancamentos();
    });
  });
}

function campo(rotulo, controle) {
  return '<label class="campo"><span>' + rotulo + '</span>' + controle + '</label>';
}

function trocarControle(controleId) {
  UI.controleId = controleId;
  S.controleAtual = controleId;
  UI.editandoLanc = null;
  UI.editandoCadastro = null;
  salvarEstado(S);
  renderApp();
}

/* ---------- Encontro de contas ---------- */

function renderEncontro() {
  var enc = encontroDeContas(S);
  var paresHtml = enc.pares.map(function (p) {
    var frase = p.valorLiquido === 0
      ? '<span class="muted">Quitado — ninguém deve nada.</span>'
      : '<strong>' + esc(curtoControle(p.devedorLiquido)) + '</strong> deve ' +
        '<strong>' + fmtBRL(p.valorLiquido) + '</strong> a ' +
        '<strong>' + esc(curtoControle(p.credorLiquido)) + '</strong>';
    return '<div class="conta-row"><span>' + esc(curtoControle(p.a)) + ' × ' +
      esc(curtoControle(p.b)) + '</span><span>' + frase + '</span></div>';
  }).join('');
  var pendHtml = enc.pendentes.length
    ? enc.pendentes.map(function (p) {
        return '<li><span class="tag tag-previsto">' + esc(rotuloVinculoTipo(p.tipo)) + '</span> ' +
          fmtData(p.data) + ' · ' + esc(p.descricao) + ' — ' +
          '<strong>' + esc(curtoControle(p.devedorId)) + '</strong> deve ' +
          '<strong>' + fmtBRL(p.valor) + '</strong> a ' +
          '<strong>' + esc(curtoControle(p.credorId)) + '</strong> ' +
          '<button type="button" class="btn-mini" data-baixar="' + p.vinculoId + '">Baixar (pagar)</button></li>';
      }).join('')
    : '<li class="muted">Nenhum vínculo pendente.</li>';
  var todos = listarVinculos(S);
  var todosHtml = todos.map(function (v) {
    return '<tr><td>' + fmtData(v.data) + '</td><td>' + esc(v.descricao) + '</td>' +
      '<td>' + esc(rotuloVinculoTipo(v.tipo)) + '</td>' +
      '<td>' + esc(curtoControle(v.origemControleId)) + ' ↔ ' +
        esc(curtoControle(v.espelhoControleId)) + '</td>' +
      '<td><span class="tag ' + (v.baixado ? 'tag-pago' : 'tag-previsto') + '">' +
        (v.baixado ? 'Baixado' + (v.baixadoEm ? ' em ' + fmtData(v.baixadoEm) : '') : 'Pendente') +
        '</span></td>' +
      '<td class="num">' + fmtBRL(v.valor) + '</td>' +
      '<td class="acoes"><button type="button" class="btn-mini danger" data-delvinc="' +
        v.vinculoId + '">Excluir vínculo</button></td></tr>';
  }).join('');
  var opControles = CONTROLES.map(function (c) {
    return '<option value="' + c.id + '">' + esc(c.nome) + '</option>';
  }).join('');
  el('view-encontro').innerHTML =
    '<h2>Encontro de Contas — os 03 controles</h2>' +
    '<p class="muted">Saldos pendentes entre os controles (reembolsos e empréstimos). ' +
      'Transferências e baixas movimentam as contas, mas nunca viram receita nem despesa.</p>' +
    '<h3>Quem deve a quem (líquido por par)</h3>' + paresHtml +
    '<h3>Pendentes</h3><ul class="vencidos">' + pendHtml + '</ul>' +
    '<form id="form-vinc" class="pj-form">' +
    '<h3>Nova transferência ou empréstimo entre controles</h3>' +
    '<div class="form-grid">' +
    campo('Tipo', '<select id="v-tipo"><option value="transferencia">Transferência (quita na hora: pró-labore, dividendos, aporte, baixa avulsa)</option>' +
      '<option value="emprestimo">Empréstimo (fica pendente até a baixa)</option></select>') +
    campo('Data', '<input type="date" id="v-data" required value="' + hojeISO() + '">') +
    campo('De (controle que envia/empresta)', '<select id="v-de">' + opControles + '</select>') +
    campo('Conta de quem envia', '<select id="v-contade"></select>') +
    campo('Para (controle que recebe)', '<select id="v-para">' + opControles + '</select>') +
    campo('Conta de quem recebe', '<select id="v-contapara"></select>') +
    campo('Descrição', '<input type="text" id="v-descricao" required placeholder="Ex.: Pró-labore do Marcos — janeiro">') +
    campo('Valor (R$)', '<input type="number" id="v-valor" step="0.01" min="0.01" required>') +
    campo('Forma', '<select id="v-forma">' + FORMAS.map(function (f) {
      return '<option' + (f === 'Transferência' ? ' selected' : '') + '>' + f + '</option>';
    }).join('') + '</select>') +
    '</div>' +
    '<p id="v-erro" class="error" hidden></p>' +
    '<p><button type="submit" class="btn-primary">Registrar</button></p></form>' +
    '<h3>Todos os vínculos</h3>' +
    '<table class="grid"><thead><tr><th>Data</th><th>Descrição</th><th>Tipo</th>' +
    '<th>Controles</th><th>Status</th><th class="num">Valor</th><th></th></tr></thead><tbody>' +
    (todosHtml || '<tr><td colspan="7" class="muted">Nenhum vínculo ainda.</td></tr>') +
    '</tbody></table>';

  var encher = function (selControle, selConta) {
    el(selConta).innerHTML = opcoes(contasDoControle(S, el(selControle).value), '', false);
  };
  el('v-de').addEventListener('change', function () { encher('v-de', 'v-contade'); });
  el('v-para').addEventListener('change', function () { encher('v-para', 'v-contapara'); });
  el('v-para').value = CONTROLES.find(function (c) { return c.id !== el('v-de').value; }).id;
  encher('v-de', 'v-contade');
  encher('v-para', 'v-contapara');
  el('form-vinc').addEventListener('submit', function (ev) {
    ev.preventDefault();
    try {
      criarTransferenciaEntreControles(S, el('v-tipo').value, {
        deControleId: el('v-de').value, deContaId: el('v-contade').value,
        paraControleId: el('v-para').value, paraContaId: el('v-contapara').value,
        data: el('v-data').value, descricao: el('v-descricao').value,
        forma: el('v-forma').value, valor: Number(el('v-valor').value), obs: '',
        criadoPor: S.sessao
      });
      salvarEstado(S);
      renderEncontro();
    } catch (e) {
      var erro = el('v-erro');
      erro.textContent = e.message;
      erro.hidden = false;
    }
  });
  Array.prototype.forEach.call(document.querySelectorAll('[data-baixar]'), function (b) {
    b.addEventListener('click', function () {
      var vid = b.getAttribute('data-baixar');
      var div = dividaDoVinculo(S, vid);
      if (!div) return;
      if (!confirm('Baixar este vínculo? ' + curtoControle(div.devedorId) + ' paga ' +
        fmtBRL(div.valor) + ' a ' + curtoControle(div.credorId) +
        ' (conta padrão de cada controle; ajuste os lançamentos depois se precisar).')) return;
      try {
        baixarVinculo(S, vid, { data: hojeISO(), criadoPor: S.sessao });
        salvarEstado(S);
        renderEncontro();
      } catch (e) { alert(e.message); }
    });
  });
  Array.prototype.forEach.call(document.querySelectorAll('[data-delvinc]'), function (b) {
    b.addEventListener('click', function () {
      if (!confirm('Excluir este vínculo INTEIRO (os dois lados e as baixas dele)?')) return;
      try {
        removerVinculo(S, b.getAttribute('data-delvinc'), false, S.sessao);
      } catch (e) { alert(e.message); return; }
      salvarEstado(S);
      renderEncontro();
    });
  });
}

/* ---------- Cadastros (do controle atual) ---------- */

function secaoCadastro(titulo, tipo, lista, camposHtml, itemHtml) {
  return '<section class="cadastro"><h3>' + titulo + '</h3>' +
    '<form class="cad-form" data-cad="' + tipo + '">' + camposHtml +
    '<button type="submit" class="btn-secondary">' +
    (UI.editandoCadastro && UI.editandoCadastro.tipo === tipo ? 'Salvar' : 'Adicionar') +
    '</button></form>' +
    '<ul class="cad-lista">' + lista.map(itemHtml).join('') + '</ul></section>';
}

function itemCadastro(tipo, x, extra) {
  var editando = UI.editandoCadastro && UI.editandoCadastro.tipo === tipo &&
    UI.editandoCadastro.id === x.id;
  return '<li class="' + (x.ativa ? '' : 'inativa') + '"><span>' + esc(x.nome) +
    (extra ? ' <span class="muted">(' + esc(extra) + ')</span>' : '') + '</span>' +
    '<span class="acoes">' +
    '<button type="button" class="btn-mini" data-cadedit="' + tipo + ':' + x.id + '">' +
      (editando ? 'Editando…' : 'Editar') + '</button> ' +
    '<button type="button" class="btn-mini" data-cadtoggle="' + tipo + ':' + x.id + '">' +
      (x.ativa ? 'Desativar' : 'Ativar') + '</button></span></li>';
}

function renderCadastros() {
  var cid = UI.controleId;
  var ed = UI.editandoCadastro;
  var contaEd = ed && ed.tipo === 'conta'
    ? S.contas.find(function (c) { return c.id === ed.id; }) : null;
  var catEd = ed && ed.tipo === 'categoria'
    ? S.categorias.find(function (c) { return c.id === ed.id; }) : null;
  var ccEd = ed && ed.tipo === 'centro'
    ? S.centrosCusto.find(function (c) { return c.id === ed.id; }) : null;

  el('view-cadastros').innerHTML =
    '<h2>Contas, categorias e centros de custo · ' + esc(nomeControle(cid)) + '</h2>' +
    '<p class="muted">Cada controle tem os seus cadastros — nada é compartilhado entre eles. ' +
      'Estrutura inicial editável. Desativar não apaga lançamentos antigos.</p>' +
    secaoCadastro('Contas', 'conta', contasDoControle(S, cid),
      '<input type="text" name="nome" required placeholder="Nome da conta" value="' +
        esc(contaEd ? contaEd.nome : '') + '">' +
      '<input type="number" name="saldo" step="0.01" placeholder="Saldo inicial (R$)" value="' +
        (contaEd ? contaEd.saldoInicial : '') + '">',
      function (c) { return itemCadastro('conta', c, 'saldo inicial ' + fmtBRL(c.saldoInicial)); }) +
    secaoCadastro('Categorias', 'categoria', categoriasDoControle(S, cid),
      '<input type="text" name="nome" required placeholder="Nome da categoria" value="' +
        esc(catEd ? catEd.nome : '') + '">' +
      '<select name="natureza">' + NATUREZAS.map(function (n) {
        return '<option value="' + n + '"' +
          (catEd && catEd.natureza === n ? ' selected' : '') + '>' +
          { receita: 'Receita', despesa: 'Despesa', neutra: 'Neutra (transferência)' }[n] +
          '</option>';
      }).join('') + '</select>',
      function (c) {
        return itemCadastro('categoria', c,
          { receita: 'receita', despesa: 'despesa', neutra: 'neutra' }[c.natureza]);
      }) +
    secaoCadastro('Centros de custo', 'centro', centrosDoControle(S, cid),
      '<input type="text" name="nome" required placeholder="Nome do centro de custo" value="' +
        esc(ccEd ? ccEd.nome : '') + '">',
      function (c) { return itemCadastro('centro', c, ''); });

  Array.prototype.forEach.call(document.querySelectorAll('.cad-form'), function (form) {
    form.addEventListener('submit', function (ev) {
      ev.preventDefault();
      var tipo = form.getAttribute('data-cad');
      var nome = form.querySelector('[name=nome]').value.trim();
      if (!nome) return;
      var editando = UI.editandoCadastro && UI.editandoCadastro.tipo === tipo
        ? UI.editandoCadastro.id : null;
      if (tipo === 'conta') {
        var saldo = Number(form.querySelector('[name=saldo]').value) || 0;
        if (editando) {
          var c = S.contas.find(function (x) { return x.id === editando; });
          c.nome = nome; c.saldoInicial = round2(saldo);
        } else {
          S.contas.push(normalizarConta({ controleId: cid, nome: nome, saldoInicial: saldo }));
        }
      } else if (tipo === 'categoria') {
        var nat = form.querySelector('[name=natureza]').value;
        if (editando) {
          var k = S.categorias.find(function (x) { return x.id === editando; });
          k.nome = nome; k.natureza = nat;
        } else {
          S.categorias.push(normalizarCategoria({ controleId: cid, nome: nome, natureza: nat }));
        }
      } else {
        if (editando) {
          var z = S.centrosCusto.find(function (x) { return x.id === editando; });
          z.nome = nome;
        } else {
          S.centrosCusto.push(normalizarCentro({ controleId: cid, nome: nome }));
        }
      }
      UI.editandoCadastro = null;
      salvarEstado(S);
      renderCadastros();
    });
  });
  Array.prototype.forEach.call(document.querySelectorAll('[data-cadedit]'), function (b) {
    b.addEventListener('click', function () {
      var p = b.getAttribute('data-cadedit').split(':');
      UI.editandoCadastro = { tipo: p[0], id: p[1] };
      renderCadastros();
    });
  });
  Array.prototype.forEach.call(document.querySelectorAll('[data-cadtoggle]'), function (b) {
    b.addEventListener('click', function () {
      var p = b.getAttribute('data-cadtoggle').split(':');
      var lista = p[0] === 'conta' ? S.contas
        : p[0] === 'categoria' ? S.categorias : S.centrosCusto;
      var item = lista.find(function (x) { return x.id === p[1]; });
      if (item) item.ativa = !item.ativa;
      salvarEstado(S);
      renderCadastros();
    });
  });
}

/* ---------- Backup / senha ---------- */

function ligarBackup() {
  el('btn-export-json').addEventListener('click', function () {
    baixarArquivo('czz-financeiro-backup-' + hojeISO() + '.json',
      exportarJSON(S), 'application/json');
  });
  el('btn-export-csv').addEventListener('click', function () {
    baixarArquivo('czz-financeiro-' + UI.controleId + '-lancamentos-' + hojeISO() + '.csv',
      exportarCSV(S, UI.controleId), 'text/csv;charset=utf-8');
  });
  el('input-import').addEventListener('change', function () {
    var arq = this.files && this.files[0];
    if (!arq) return;
    var leitor = new FileReader();
    leitor.onload = async function () {
      try {
        var novo = importarEstado(String(leitor.result));
        var sessaoAntiga = S.sessao;
        S = novo;
        S.sessao = sessaoPosImportacao(
          MODO_REMOTO,
          !!(MODO_REMOTO && window.CZZSupabase.logado()),
          sessaoAntiga, S);
        if (MODO_REMOTO && window.CZZSupabase.logado()) {
          /* Remoto: a sessão vive no cliente Supabase, não na senha
           * local — importar backup não derruba o login. E o estado
           * importado precisa chegar ao banco NA HORA: sync imediato
           * e aguardado, sem o debounce de salvarEstado (um novo
           * login cancelaria o timer e baixaria o estado antigo do
           * banco por cima do importado). */
          var sincronizou = await sincronizarEstadoAgora(S);
          if (S.sessao) renderApp(); else renderLogin();
          alert(sincronizou
            ? 'Backup importado e sincronizado com o Supabase.'
            : 'Backup importado neste aparelho, mas a sincronização com o Supabase FALHOU — o erro aparece no status no topo da tela e os dados seguem salvos localmente. Não importe de novo antes de verificar.');
          return;
        }
        salvarEstado(S);
        if (S.sessao) renderApp(); else renderLogin();
        alert('Backup importado com sucesso.');
      } catch (e) {
        alert('Não foi possível importar: ' + e.message);
      }
    };
    leitor.readAsText(arq);
    this.value = '';
  });
  el('form-senha').addEventListener('submit', async function (ev) {
    ev.preventDefault();
    var msg = el('senha-msg');
    try {
      await trocarSenha(S, S.sessao,
        el('senha-atual').value, el('senha-nova').value, el('senha-conf').value);
      salvarEstado(S);
      msg.textContent = 'Senha alterada.';
      msg.className = 'warn';
      ev.target.reset();
    } catch (e) {
      msg.textContent = e.message;
      msg.className = 'error';
    }
    msg.hidden = false;
  });
}

/* ---------- Inicialização ---------- */

function init() {
  S = carregarEstado();
  ligarIndicadorSalvamento();
  salvarConcluido();
  UI.controleId = S.controleAtual || 'czz';
  el('login-btn').addEventListener('click', acaoLogin);
  el('login-senha').addEventListener('keydown', function (ev) {
    if (ev.key === 'Enter') acaoLogin();
  });
  Array.prototype.forEach.call(document.querySelectorAll('.tab'), function (b) {
    b.addEventListener('click', function () {
      UI.aba = b.getAttribute('data-aba');
      renderApp();
    });
  });
  Array.prototype.forEach.call(document.querySelectorAll('.controle-btn'), function (b) {
    b.addEventListener('click', function () {
      trocarControle(b.getAttribute('data-controle'));
    });
  });
  el('btn-sair').addEventListener('click', function () {
    if (MODO_REMOTO) window.CZZSupabase.sair();
    logout(S);
    salvarEstado(S);
    renderLogin();
  });
  ligarBackup();
  if (MODO_REMOTO) {
    if (window.CZZSupabase.logado()) {
      window.CZZSupabase.meuPerfil().then(async function (perfil) {
        if (!perfil) { renderLogin(); return; }
        var base = estadoInicial();
        S = await window.CZZSupabase.baixarEstado(base.usuarios, base.controles);
        S.sessao = perfil.usuario_id;
        UI.usuarioEscolhido = perfil.usuario_id;
        salvarEstado(S);
        renderApp();
        atualizarSyncStatus(true);
      }).catch(function (e) {
        renderLogin();
        var erro = el('login-erro');
        erro.textContent = 'Não foi possível carregar os dados do Supabase: ' + e.message;
        erro.hidden = false;
      });
    } else {
      renderLogin();
    }
    return;
  }
  if (S.sessao && buscarUsuario(S, S.sessao)) renderApp();
  else renderLogin();
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('sw.js').catch(function () { /* opcional */ });
  }
}

if (typeof document !== 'undefined') {
  document.addEventListener('DOMContentLoaded', init);
}

/* ============================== Exportações (Node/testes) ============================== */

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    STORAGE_KEY: STORAGE_KEY,
    USUARIOS: USUARIOS,
    USUARIOS_MESTRES: USUARIOS_MESTRES,
    papelUsuario: papelUsuario, nomeUsuario: nomeUsuario, pode: pode,
    lancamentoBaixado: lancamentoBaixado,
    CONTROLES: CONTROLES,
    TIPOS: TIPOS, STATUS_LISTA: STATUS_LISTA, FORMAS: FORMAS,
    VINCULO_TIPOS: VINCULO_TIPOS,
    estadoInicial: estadoInicial,
    carregarEstado: carregarEstado, salvarEstado: salvarEstado,
    sincronizarEstadoAgora: sincronizarEstadoAgora,
    migrarEstado: migrarEstado,
    importarEstado: importarEstado, exportarJSON: exportarJSON,
    sessaoPosImportacao: sessaoPosImportacao,
    gerarSal: gerarSal, sha256Hex: sha256Hex,
    buscarUsuario: buscarUsuario, usuarioTemSenha: usuarioTemSenha,
    definirSenha: definirSenha, verificarSenha: verificarSenha,
    login: login, logout: logout, trocarSenha: trocarSenha,
    buscarControle: buscarControle, nomeControle: nomeControle,
    contasDoControle: contasDoControle, categoriasDoControle: categoriasDoControle,
    centrosDoControle: centrosDoControle, lancamentosDoControle: lancamentosDoControle,
    contaPadrao: contaPadrao, categoriaNeutra: categoriaNeutra,
    normalizarConta: normalizarConta, normalizarCategoria: normalizarCategoria,
    normalizarCentro: normalizarCentro,
    normalizarLancamento: normalizarLancamento, validarLancamento: validarLancamento,
    adicionarLancamento: adicionarLancamento, atualizarLancamento: atualizarLancamento,
    removerLancamento: removerLancamento, removerVinculo: removerVinculo,
    parDoLancamento: parDoLancamento, parDoVinculo: parDoVinculo,
    buscarVinculo: buscarVinculo, criarReembolso: criarReembolso,
    criarTransferenciaEntreControles: criarTransferenciaEntreControles,
    baixarVinculo: baixarVinculo, dividaDoVinculo: dividaDoVinculo,
    encontroDeContas: encontroDeContas, listarVinculos: listarVinculos,
    statusEfetivo: statusEfetivo, classificar: classificar,
    resumoMensal: resumoMensal, saldoConta: saldoConta,
    listarVencidos: listarVencidos, ultimosLancamentos: ultimosLancamentos,
    filtrarLancamentos: filtrarLancamentos, exportarCSV: exportarCSV,
    fmtBRL: fmtBRL, fmtData: fmtData, mesDe: mesDe, somarMes: somarMes,
    nomeMes: nomeMes, hojeISO: hojeISO, round2: round2
  };
}
