/* CZZ Financeiro — cliente mínimo do Supabase via REST (Auth + PostgREST).
 *
 * Sem biblioteca externa: o app continua JS puro, sem build. Este
 * arquivo só é usado quando existe config.js com SUPABASE_URL e
 * SUPABASE_ANON_KEY preenchidos; sem config, o app roda 100% local
 * (localStorage) e nada aqui é chamado.
 *
 * Desenho de acesso:
 *  - Humanos (Marcos/Dilma, mestres) entram com e-mail/senha do
 *    Supabase Auth e usam o app normalmente.
 *  - Agentes (Alia/Mia, CFO) têm usuários Auth PRÓPRIOS (papel cfo na
 *    tabela perfis) e usam esta mesma API de fora do navegador, com
 *    credenciais guardadas só no ambiente de cada agente — revogáveis
 *    desativando o usuário no painel. Nada disso fica no repositório.
 *  - A chave service_role NÃO é usada em lugar nenhum deste desenho.
 *
 * Sincronização v1 (documentada no plano): ao entrar, o estado é
 * baixado das tabelas e montado no mesmo formato do modo local; a
 * cada salvar, o app faz upsert de todas as linhas e apaga as que
 * sumiram do estado (sync completo — adequado à escala de 2 pessoas
 * + 2 agentes; sync incremental é refinamento futuro).
 */
'use strict';

(function () {
  var cfg = (typeof window !== 'undefined' && window.CZZ_FINANCEIRO_CONFIG) || null;
  if (!cfg || !cfg.SUPABASE_URL || !cfg.SUPABASE_ANON_KEY) {
    window.CZZSupabase = null;
    return;
  }
  var URL_BASE = String(cfg.SUPABASE_URL).replace(/\/+$/, '');
  var ANON = String(cfg.SUPABASE_ANON_KEY);
  var sessaoRemota = null; // { access_token, user }
  try {
    var salva = localStorage.getItem('czz-financeiro-sessao-remota');
    if (salva) sessaoRemota = JSON.parse(salva);
  } catch (e) { /* sem sessão salva */ }

  function headers(extra) {
    var h = {
      'apikey': ANON,
      'Content-Type': 'application/json'
    };
    if (sessaoRemota && sessaoRemota.access_token) {
      h['Authorization'] = 'Bearer ' + sessaoRemota.access_token;
    } else {
      h['Authorization'] = 'Bearer ' + ANON;
    }
    return Object.assign(h, extra || {});
  }

  async function chamar(caminho, opcoes) {
    var resp = await fetch(URL_BASE + caminho, opcoes);
    if (!resp.ok) {
      var texto = '';
      try { texto = await resp.text(); } catch (e) { /* ignora */ }
      throw new Error('Supabase respondeu ' + resp.status + (texto ? ': ' + texto.slice(0, 300) : ''));
    }
    if (resp.status === 204) return null;
    var corpo = await resp.text();
    return corpo ? JSON.parse(corpo) : null;
  }

  function rest(tabela, opcoes) {
    return chamar('/rest/v1/' + tabela + (opcoes && opcoes.query ? '?' + opcoes.query : ''), {
      method: (opcoes && opcoes.method) || 'GET',
      headers: headers(opcoes && opcoes.headers),
      body: opcoes && opcoes.body ? JSON.stringify(opcoes.body) : undefined
    });
  }

  /* ---------- Auth ---------- */

  async function entrar(email, senha) {
    var dados = await chamar('/auth/v1/token?grant_type=password', {
      method: 'POST',
      headers: { 'apikey': ANON, 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: email, password: senha })
    });
    sessaoRemota = dados;
    try {
      localStorage.setItem('czz-financeiro-sessao-remota', JSON.stringify(dados));
    } catch (e) { /* segue só em memória */ }
    return dados.user;
  }

  function sair() {
    sessaoRemota = null;
    try { localStorage.removeItem('czz-financeiro-sessao-remota'); } catch (e) { /* ok */ }
  }

  function logado() { return !!(sessaoRemota && sessaoRemota.access_token); }

  async function meuPerfil() {
    if (!logado()) return null;
    var linhas = await rest('perfis', {
      query: 'select=usuario_id,nome,papel&auth_user_id=eq.' +
        encodeURIComponent(sessaoRemota.user.id)
    });
    return linhas && linhas[0] ? linhas[0] : null;
  }

  /* ---------- Mapeamento estado (app) <-> linhas (banco) ---------- */

  function contaParaLinha(c) {
    return { id: c.id, controle_id: c.controleId, nome: c.nome,
      saldo_inicial: c.saldoInicial, ativa: c.ativa };
  }
  function categoriaParaLinha(c) {
    return { id: c.id, controle_id: c.controleId, nome: c.nome,
      natureza: c.natureza, ativa: c.ativa };
  }
  function centroParaLinha(c) {
    return { id: c.id, controle_id: c.controleId, nome: c.nome, ativa: c.ativa };
  }
  function lancParaLinha(l) {
    return {
      id: l.id, controle_id: l.controleId, data: l.data, tipo: l.tipo,
      descricao: l.descricao, categoria_id: l.categoriaId, conta_id: l.contaId,
      conta_destino_id: l.contaDestinoId, fornecedor: l.fornecedor,
      forma: l.forma, centro_custo_id: l.centroCustoId,
      recorrente: l.recorrente, status: l.status, valor: l.valor,
      obs: l.obs, comprovante: l.comprovante || '',
      criado_por: l.criadoPor, editado_por: l.editadoPor,
      vinculo_id: l.vinculoId, vinculo_tipo: l.vinculoTipo,
      vinculo_papel: l.vinculoPapel, vinculo_controle_id: l.vinculoControleId,
      vinculo_baixado: l.vinculoBaixado,
      vinculo_baixado_em: l.vinculoBaixadoEm, baixa_vinculo_id: l.baixaVinculoId
    };
  }
  function linhaParaLanc(r) {
    return {
      id: r.id, controleId: r.controle_id, data: r.data, tipo: r.tipo,
      descricao: r.descricao, categoriaId: r.categoria_id, contaId: r.conta_id,
      contaDestinoId: r.conta_destino_id, fornecedor: r.fornecedor,
      forma: r.forma, centroCustoId: r.centro_custo_id,
      recorrente: r.recorrente, status: r.status, valor: Number(r.valor),
      obs: r.obs, comprovante: r.comprovante || '',
      criadoPor: r.criado_por, editadoPor: r.editado_por,
      vinculoId: r.vinculo_id, vinculoTipo: r.vinculo_tipo,
      vinculoPapel: r.vinculo_papel, vinculoControleId: r.vinculo_controle_id,
      vinculoBaixado: r.vinculo_baixado,
      vinculoBaixadoEm: r.vinculo_baixado_em, baixaVinculoId: r.baixa_vinculo_id
    };
  }

  /* Baixa todas as tabelas e monta o estado no formato do app.
   * Usuários/senhas NÃO vêm daqui: no modo remoto, quem autentica é o
   * Supabase Auth; a lista de usuários exibida é a fixa do app. */
  async function baixarEstado(usuariosBase, controlesBase) {
    var contas = await rest('contas', { query: 'select=*' });
    var categorias = await rest('categorias', { query: 'select=*' });
    var centros = await rest('centros_custo', { query: 'select=*' });
    var lancs = await rest('lancamentos', { query: 'select=*&order=data' });
    return {
      versao: 2,
      usuarios: usuariosBase,
      sessao: null,
      controles: controlesBase,
      controleAtual: 'czz',
      contas: (contas || []).map(function (r) {
        return { id: r.id, controleId: r.controle_id, nome: r.nome,
          saldoInicial: Number(r.saldo_inicial), ativa: r.ativa };
      }),
      categorias: (categorias || []).map(function (r) {
        return { id: r.id, controleId: r.controle_id, nome: r.nome,
          natureza: r.natureza, ativa: r.ativa };
      }),
      centrosCusto: (centros || []).map(function (r) {
        return { id: r.id, controleId: r.controle_id, nome: r.nome, ativa: r.ativa };
      }),
      lancamentos: (lancs || []).map(linhaParaLanc)
    };
  }

  /* Sync completo: upsert de tudo + delete do que sumiu do estado. */
  async function sincronizar(st) {
    var tabelas = [
      { nome: 'contas', linhas: st.contas.map(contaParaLinha) },
      { nome: 'categorias', linhas: st.categorias.map(categoriaParaLinha) },
      { nome: 'centros_custo', linhas: st.centrosCusto.map(centroParaLinha) },
      { nome: 'lancamentos', linhas: st.lancamentos.map(lancParaLinha) }
    ];
    for (var i = 0; i < tabelas.length; i++) {
      var t = tabelas[i];
      if (t.linhas.length) {
        await rest(t.nome, {
          method: 'POST',
          headers: { 'Prefer': 'resolution=merge-duplicates,return=minimal' },
          body: t.linhas
        });
      }
      var atuais = await rest(t.nome, { query: 'select=id' });
      var vivos = {};
      t.linhas.forEach(function (l) { vivos[l.id] = true; });
      var mortos = (atuais || []).filter(function (r) { return !vivos[r.id]; });
      for (var j = 0; j < mortos.length; j++) {
        await rest(t.nome, {
          method: 'DELETE',
          query: 'id=eq.' + encodeURIComponent(mortos[j].id),
          headers: { 'Prefer': 'return=minimal' }
        });
      }
    }
    return true;
  }

  window.CZZSupabase = {
    configurado: true,
    entrar: entrar,
    sair: sair,
    logado: logado,
    meuPerfil: meuPerfil,
    baixarEstado: baixarEstado,
    sincronizar: sincronizar
  };
})();
