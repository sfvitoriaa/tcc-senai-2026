lucide.createIcons();

// =========================================================
// PARÂMETROS CONFIGURÁVEIS
// =========================================================
const PADRAO = { atencao: 45.0, critica: 65.0, intervaloSeg: 2, som: true, nuvem: true };

let TEMP_ATENCAO = PADRAO.atencao;
let TEMP_CRITICA = PADRAO.critica;
let intervaloMs = PADRAO.intervaloSeg * 1000;
let somAtivo = PADRAO.som;
let salvarNuvem = PADRAO.nuvem;
let timerFirebase = null;

let segundosUptime = 0;
let ultimoEstado = 'NORMAL';
let estadoIconeExibido = null;
let contadorAlertas = 0;
let contadorLeituras = 0;

const MAX_MEMORIA = 5000; // máximo de leituras mantidas na memória do navegador

// Armazenamento em memória para Histórico, Estatísticas e Alertas
const historicoCompleto = [];
const listaAlertas = [];

// Período exibido em cada gráfico, em minutos (0 = tudo)
const periodoGrafico = { dash: 30, grafico: 60 };
let corteGrafico = 0; // usado por "Limpar gráfico": só mostra pontos depois deste instante

const SUBTITULOS_ABAS = {
  dashboard: 'Visão geral em tempo real do motor',
  grafico: 'Análise térmica detalhada e indicadores estatísticos',
  historico: 'Base completa de leituras registradas pelo sensor',
  alertas: 'Gerenciamento e reconhecimento de alarmes industriais',
  configuracoes: 'Ajuste de setpoints e parâmetros de comunicação IIoT',
  sobre: 'Documentação técnica e ficha do projeto TCC SENAI'
};

// =========================================================
// UTILITÁRIOS
// =========================================================
// Troca o ícone Lucide dentro de um elemento (o Lucide substitui <i> por <svg>)
function trocarIcone(idContainer, nomeIcone) {
  const el = document.getElementById(idContainer);
  if (!el) return;
  el.innerHTML = `<i data-lucide="${nomeIcone}"></i>`;
  lucide.createIcons();
}

function girarCooler(ligado) {
  const svg = document.querySelector('#cooler-circle svg');
  if (svg) svg.classList.toggle('girando', ligado);
}

function formatarDataHora(ts) {
  const d = new Date(ts);
  return `${d.toLocaleDateString('pt-BR')} - ${d.toLocaleTimeString('pt-BR')}`;
}

// Salva as preferências no navegador (sobrevivem ao fechar a página)
const CHAVE_CFG = 'motorguard_cfg';

function salvarCfgLocal() {
  try {
    localStorage.setItem(CHAVE_CFG, JSON.stringify({
      atencao: TEMP_ATENCAO,
      critica: TEMP_CRITICA,
      intervaloSeg: intervaloMs / 1000,
      som: somAtivo,
      nuvem: salvarNuvem
    }));
  } catch (e) { /* navegador bloqueou o armazenamento: segue sem salvar */ }
}

function carregarCfgLocal() {
  try {
    const c = JSON.parse(localStorage.getItem(CHAVE_CFG) || 'null');
    if (!c) return;
    if (typeof c.atencao === 'number') TEMP_ATENCAO = c.atencao;
    if (typeof c.critica === 'number') TEMP_CRITICA = c.critica;
    if (typeof c.intervaloSeg === 'number') intervaloMs = c.intervaloSeg * 1000;
    if (typeof c.som === 'boolean') somAtivo = c.som;
    if (typeof c.nuvem === 'boolean') salvarNuvem = c.nuvem;
  } catch (e) { /* ignora configuração corrompida */ }
}

// =========================================================
// 1. NAVEGAÇÃO ENTRE ABAS
// =========================================================
function mudarAba(nomeAba, botao) {
  const secao = document.getElementById(`tab-${nomeAba}`);
  if (!secao) return;

  document.querySelectorAll('.nav-item').forEach(btn => btn.classList.remove('active'));
  const btnAtivo = botao || document.querySelector(`.nav-item[data-tab="${nomeAba}"]`);
  if (btnAtivo) btnAtivo.classList.add('active');

  document.querySelectorAll('.tab-section').forEach(sec => sec.classList.remove('active'));
  secao.classList.add('active');

  document.getElementById('page-title').textContent = nomeAba.toUpperCase();
  document.getElementById('page-subtitle').textContent = SUBTITULOS_ABAS[nomeAba] || '';

  // Gráficos criados em abas ocultas precisam recalcular o tamanho ao aparecer
  if (nomeAba === 'grafico') {
    graficoExpandido.resize();
    graficoExpandido.update();
  } else if (nomeAba === 'dashboard') {
    graficoDashboard.resize();
    graficoDashboard.update();
  }

  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function irParaAba(nomeAba) {
  mudarAba(nomeAba, document.querySelector(`.nav-item[data-tab="${nomeAba}"]`));
}

// =========================================================
// 2. RELÓGIO E UPTIME
// =========================================================
function atualizarRelogio() {
  const agora = new Date();
  document.getElementById('relogio-hora').textContent = agora.toLocaleTimeString('pt-BR');
  document.getElementById('relogio-data').textContent = agora.toLocaleDateString('pt-BR');

  segundosUptime++;
  const h = String(Math.floor(segundosUptime / 3600)).padStart(2, '0');
  const m = String(Math.floor((segundosUptime % 3600) / 60)).padStart(2, '0');
  const s = String(segundosUptime % 60).padStart(2, '0');
  document.getElementById('sys-uptime').textContent = `${h}h ${m}m ${s}s`;
}
setInterval(atualizarRelogio, 1000);
atualizarRelogio();

// =========================================================
// 3. GRÁFICOS COM SELETOR DE PERÍODO
// =========================================================
function criarConfigGrafico(ctx) {
  const gradiente = ctx.createLinearGradient(0, 0, 0, 260);
  gradiente.addColorStop(0, 'rgba(56, 189, 248, 0.35)');
  gradiente.addColorStop(1, 'rgba(56, 189, 248, 0.0)');

  return new Chart(ctx, {
    type: 'line',
    data: {
      labels: [],
      datasets: [{
        label: 'Temperatura (°C)',
        data: [],
        borderColor: '#38bdf8',
        backgroundColor: gradiente,
        borderWidth: 2,
        pointRadius: 3,
        pointBackgroundColor: '#38bdf8',
        fill: true,
        tension: 0.35
      }]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      animation: false,
      plugins: { legend: { display: false } },
      scales: {
        x: { grid: { display: false }, ticks: { color: '#8b9bb4', font: { size: 11 }, maxTicksLimit: 8 } },
        y: { min: 0, max: 90, grid: { color: 'rgba(255,255,255,0.05)' }, ticks: { color: '#8b9bb4', font: { size: 11 } } }
      }
    }
  });
}

const graficoDashboard = criarConfigGrafico(document.getElementById('graficoTemperatura').getContext('2d'));
const graficoExpandido = criarConfigGrafico(document.getElementById('graficoExpandido').getContext('2d'));

// Leituras (da mais antiga para a mais nova) dentro do período escolhido
function pontosDoPeriodo(minutos) {
  const inicioPeriodo = minutos === 0 ? 0 : Date.now() - minutos * 60000;
  const inicio = Math.max(inicioPeriodo, corteGrafico);
  return historicoCompleto.filter(h => h.ts >= inicio).reverse();
}

function rotuloPonto(ts, minutos) {
  const d = new Date(ts);
  const comSegundos = minutos !== 0 && minutos <= 60;
  const hora = d.toLocaleTimeString('pt-BR', {
    hour: '2-digit',
    minute: '2-digit',
    second: comSegundos ? '2-digit' : undefined
  });
  if (minutos === 0 || minutos >= 1440) {
    return `${d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })} ${hora}`;
  }
  return hora;
}

function atualizarGrafico(chart, minutos) {
  let pts = pontosDoPeriodo(minutos);

  // Em períodos longos reduz a quantidade de pontos para o gráfico ficar leve
  const MAX_PONTOS = 150;
  if (pts.length > MAX_PONTOS) {
    const passo = Math.ceil(pts.length / MAX_PONTOS);
    pts = pts.filter((_, i) => i % passo === 0 || i === pts.length - 1);
  }

  chart.data.labels = pts.map(p => rotuloPonto(p.ts, minutos));
  chart.data.datasets[0].data = pts.map(p => p.temperatura);
  chart.data.datasets[0].pointRadius = pts.length > 60 ? 0 : 3;
  chart.update();
}

function atualizarGraficos() {
  atualizarGrafico(graficoDashboard, periodoGrafico.dash);
  atualizarGrafico(graficoExpandido, periodoGrafico.grafico);
}

function mudarPeriodo(qual, valor) {
  periodoGrafico[qual] = parseInt(valor, 10);
  corteGrafico = 0; // escolher um período volta a mostrar os dados
  atualizarGraficos();
}

function limparGrafico() {
  corteGrafico = Date.now();
  atualizarGraficos();
}

// =========================================================
// 4. ALARME SONORO
// =========================================================
let audioCtx = null;
let timerAlarme = null;

// Navegadores só liberam áudio depois de um clique do usuário
function garantirAudio() {
  try {
    if (!audioCtx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      audioCtx = new AC();
    }
    if (audioCtx.state === 'suspended') audioCtx.resume();
    return audioCtx;
  } catch (e) {
    return null;
  }
}
document.addEventListener('click', garantirAudio);

function bip(inicio, duracao, frequencia) {
  const ctx = garantirAudio();
  if (!ctx) return;
  const t0 = ctx.currentTime + inicio;
  const osc = ctx.createOscillator();
  const ganho = ctx.createGain();
  osc.type = 'square';
  osc.frequency.value = frequencia;
  ganho.gain.setValueAtTime(0.0001, t0);
  ganho.gain.exponentialRampToValueAtTime(0.15, t0 + 0.02);
  ganho.gain.exponentialRampToValueAtTime(0.0001, t0 + duracao);
  osc.connect(ganho);
  ganho.connect(ctx.destination);
  osc.start(t0);
  osc.stop(t0 + duracao + 0.05);
}

function tocarAlarme() {
  if (!somAtivo) return;
  bip(0.0, 0.25, 880);
  bip(0.35, 0.25, 880);
  bip(0.7, 0.25, 1100);
}

// O alarme continua enquanto o motor estiver crítico e houver alerta não reconhecido
function deveAlarmar() {
  return ultimoEstado === 'CRITICO' && listaAlertas.some(a => a.tipo === 'crit' && !a.reconhecido);
}

function iniciarAlarme() {
  pararAlarme();
  tocarAlarme();
  timerAlarme = setInterval(() => {
    if (!deveAlarmar()) pararAlarme();
    else tocarAlarme();
  }, 3000);
}

function pararAlarme() {
  if (timerAlarme) {
    clearInterval(timerAlarme);
    timerAlarme = null;
  }
}

function testarAlarme() {
  if (!somAtivo) {
    mostrarFeedback('Ative o som de alarme para testar.', false);
    return;
  }
  garantirAudio();
  tocarAlarme();
}

function definirSom(ativo, persistir = true) {
  somAtivo = ativo;
  document.getElementById('cfg-som').checked = ativo;
  trocarIcone('btn-som', ativo ? 'volume-2' : 'volume-x');
  document.getElementById('btn-som').title = ativo ? 'Som de alarme ligado (clique para silenciar)' : 'Som de alarme desligado (clique para ativar)';
  document.getElementById('btn-som').classList.toggle('mudo', !ativo);

  if (!ativo) pararAlarme();
  else if (deveAlarmar() && !timerAlarme) iniciarAlarme();

  if (persistir) salvarCfgLocal();
}

function alternarSom() {
  garantirAudio();
  definirSom(!somAtivo);
}

// =========================================================
// 5. PROCESSAMENTO DE LEITURAS EM TEMPO REAL
// =========================================================
// origem: 'sensor' (vem do Firebase, vai para o histórico na nuvem) ou 'teste' (botões locais)
function receberDadosSensor(temperatura, origem = 'sensor') {
  if (isNaN(temperatura)) return;

  const agora = new Date();
  const horaStr = agora.toLocaleTimeString('pt-BR');
  const dataHoraStr = `${agora.toLocaleDateString('pt-BR')} - ${horaStr}`;

  document.getElementById('temp-atual').textContent = temperatura.toFixed(1);
  document.getElementById('sys-last-update').textContent = horaStr;

  const statusBg = document.getElementById('status-icon-bg');
  const statusTexto = document.getElementById('status-motor-texto');
  const statusDesc = document.getElementById('status-motor-desc');
  const coolerTexto = document.getElementById('cooler-texto');
  const coolerDesc = document.getElementById('cooler-desc');
  const nivelTexto = document.getElementById('nivel-texto');
  const ponteiro = document.getElementById('ponteiro-nivel');

  const pct = Math.min(95, Math.max(5, (temperatura / 85) * 100));
  ponteiro.style.left = `${pct}%`;

  let estadoAtual;
  let coolerEstado;

  if (temperatura < TEMP_ATENCAO) {
    estadoAtual = 'NORMAL';
    coolerEstado = 'DESLIGADO';

    statusBg.className = 'icon-circle green';
    statusTexto.className = 'kpi-status green-text';
    statusTexto.textContent = 'NORMAL';
    statusDesc.textContent = 'Operação segura';

    coolerTexto.className = 'kpi-status neutral-text';
    coolerTexto.textContent = 'DESLIGADO';
    coolerDesc.textContent = 'Sistema em repouso';

    nivelTexto.className = 'nivel-titulo green-text';
    nivelTexto.textContent = 'NORMAL';
    ultimoEstado = 'NORMAL';

  } else if (temperatura < TEMP_CRITICA) {
    estadoAtual = 'ATENCAO';
    coolerEstado = 'LIGADO';

    statusBg.className = 'icon-circle yellow';
    statusTexto.className = 'kpi-status yellow-text';
    statusTexto.textContent = 'ATENÇÃO';
    statusDesc.textContent = 'Elevação térmica';

    coolerTexto.className = 'kpi-status blue-text';
    coolerTexto.textContent = 'LIGADO';
    coolerDesc.textContent = 'Resfriamento ativo';

    nivelTexto.className = 'nivel-titulo yellow-text';
    nivelTexto.textContent = 'ATENÇÃO';

    if (ultimoEstado !== 'ATENCAO') {
      registrarAlerta('warn', 'Temperatura em nível de atenção', temperatura, dataHoraStr);
      ultimoEstado = 'ATENCAO';
    }

  } else {
    estadoAtual = 'CRITICO';
    coolerEstado = 'LIGADO (MÁX)';

    statusBg.className = 'icon-circle red';
    statusTexto.className = 'kpi-status red-text';
    statusTexto.textContent = 'CRÍTICO';
    statusDesc.textContent = 'Superaquecimento!';

    coolerTexto.className = 'kpi-status blue-text';
    coolerTexto.textContent = 'LIGADO';
    coolerDesc.textContent = 'Resfriamento máximo';

    nivelTexto.className = 'nivel-titulo red-text';
    nivelTexto.textContent = 'CRÍTICO';

    if (ultimoEstado !== 'CRITICO') {
      registrarAlerta('crit', 'Temperatura crítica detectada', temperatura, dataHoraStr);
      ultimoEstado = 'CRITICO';
      iniciarAlarme();
    }
  }

  // Ícone do status (só recria quando o estado muda)
  if (estadoIconeExibido !== estadoAtual) {
    const icones = { NORMAL: 'check', ATENCAO: 'alert-triangle', CRITICO: 'flame' };
    trocarIcone('status-icon-bg', icones[estadoAtual]);
    estadoIconeExibido = estadoAtual;
  }
  girarCooler(estadoAtual !== 'NORMAL');

  // Salva no Histórico Completo
  const registro = {
    id: ++contadorLeituras,
    ts: agora.getTime(),
    dataHora: dataHoraStr,
    temperatura: temperatura,
    status: estadoAtual,
    cooler: coolerEstado
  };
  historicoCompleto.unshift(registro);
  if (historicoCompleto.length > MAX_MEMORIA) historicoCompleto.pop();

  // Atualiza lista resumida do Dashboard
  const lista = document.getElementById('lista-leituras');
  const vazio = lista.querySelector('.vazio');
  if (vazio) vazio.remove();
  const item = document.createElement('li');
  item.innerHTML = `<span>${horaStr}</span><strong>${temperatura.toFixed(1)} °C</strong>`;
  lista.prepend(item);
  while (lista.children.length > 5) lista.removeChild(lista.lastChild);

  atualizarGraficos();
  atualizarEstatisticas();
  renderizarHistoricoCompleto();

  if (origem === 'sensor') salvarLeituraNuvem(registro);
}

// =========================================================
// 6. ESTATÍSTICAS, HISTÓRICO E EXPORTAÇÃO CSV
// =========================================================
function atualizarEstatisticas() {
  if (historicoCompleto.length === 0) {
    document.getElementById('stat-min').textContent = '-- °C';
    document.getElementById('stat-med').textContent = '-- °C';
    document.getElementById('stat-max').textContent = '-- °C';
    document.getElementById('stat-total').textContent = '0';
    return;
  }
  const temps = historicoCompleto.map(h => h.temperatura);
  const min = Math.min(...temps);
  const max = Math.max(...temps);
  const med = temps.reduce((acc, v) => acc + v, 0) / temps.length;

  document.getElementById('stat-min').textContent = `${min.toFixed(1)} °C`;
  document.getElementById('stat-med').textContent = `${med.toFixed(1)} °C`;
  document.getElementById('stat-max').textContent = `${max.toFixed(1)} °C`;
  document.getElementById('stat-total').textContent = historicoCompleto.length;
}

function renderizarHistoricoCompleto() {
  const filtro = document.getElementById('filtro-historico').value;
  const tbody = document.getElementById('tabela-historico-completo');
  tbody.innerHTML = '';

  const filtrados = historicoCompleto.filter(item => filtro === 'TODOS' || item.status === filtro);

  if (filtrados.length === 0) {
    tbody.innerHTML = '<tr><td colspan="5" class="tabela-vazia">Nenhuma leitura encontrada.</td></tr>';
    return;
  }

  filtrados.slice(0, 100).forEach(reg => {
    const classePill = reg.status === 'CRITICO' ? 'ativo' : (reg.status === 'ATENCAO' ? 'warn' : 'ok');
    const rotulo = reg.status === 'ATENCAO' ? 'ATENÇÃO' : (reg.status === 'CRITICO' ? 'CRÍTICO' : 'NORMAL');
    const tr = document.createElement('tr');
    tr.innerHTML = `
      <td>#${reg.id}</td>
      <td>${reg.dataHora}</td>
      <td><strong>${reg.temperatura.toFixed(1)} °C</strong></td>
      <td><span class="status-pill ${classePill}">${rotulo}</span></td>
      <td>${reg.cooler}</td>
    `;
    tbody.appendChild(tr);
  });
}

async function limparHistorico() {
  if (historicoCompleto.length === 0) return;
  if (!confirm('Deseja apagar todas as leituras do histórico desta tela?')) return;

  historicoCompleto.length = 0;
  contadorLeituras = 0;
  corteGrafico = 0;
  ultimaGravacao = { temp: null, ts: 0 };

  const lista = document.getElementById('lista-leituras');
  lista.innerHTML = '<li class="vazio">Aguardando leituras...</li>';

  atualizarEstatisticas();
  renderizarHistoricoCompleto();
  atualizarGraficos();

  // Pergunta separado para não apagar o histórico da nuvem sem querer
  if (salvarNuvem && confirm('Apagar também o histórico salvo na nuvem (Firebase)?\n\nOK = apaga na nuvem também\nCancelar = mantém na nuvem (volta a aparecer ao reabrir o site)')) {
    try {
      const resposta = await fetch(FIREBASE_HIST, { method: 'DELETE' });
      if (!resposta.ok) throw new Error(`HTTP ${resposta.status}`);
      statusNuvem('Ativo', 'green-text');
    } catch (erro) {
      console.error('Erro ao apagar histórico na nuvem:', erro);
      statusNuvem('Erro ao apagar', 'red-text');
      alert('O histórico local foi apagado, mas não foi possível apagar na nuvem. Verifique as regras do Firebase.');
    }
  }
}

function exportarCSV() {
  if (historicoCompleto.length === 0) return alert('Ainda não há leituras para exportar.');
  let csv = '\uFEFFID;Data_Hora;Temperatura_C;Status;Cooler\n';
  historicoCompleto.forEach(r => {
    csv += `${r.id};${r.dataHora};${r.temperatura.toFixed(1).replace('.', ',')};${r.status};${r.cooler}\n`;
  });

  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = `relatorio_motorguard_${new Date().toISOString().slice(0, 10)}.csv`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(link.href);
}

// =========================================================
// 7. GESTÃO DE ALERTAS
// =========================================================
function registrarAlerta(tipo, mensagem, temp, dataHora) {
  listaAlertas.unshift({
    id: ++contadorAlertas,
    tipo,
    mensagem,
    temperatura: temp,
    dataHora,
    reconhecido: false
  });
  renderizarAlertas();
}

function reconhecerAlerta(id) {
  const alerta = listaAlertas.find(a => a.id === id);
  if (alerta) alerta.reconhecido = true;
  renderizarAlertas();
}

function reconhecerTodosAlertas() {
  listaAlertas.forEach(a => a.reconhecido = true);
  renderizarAlertas();
}

function limparAlertas() {
  if (listaAlertas.length === 0) return;
  if (!confirm('Deseja apagar todos os alertas da lista?')) return;
  listaAlertas.length = 0;
  ultimoEstado = 'NORMAL';
  renderizarAlertas();
}

function renderizarAlertas() {
  const tbodyDash = document.getElementById('tabela-alertas-body');
  const tbodyFull = document.getElementById('tabela-alertas-completa');
  const badge = document.getElementById('badge-alertas');

  // Reconhecer o alerta crítico silencia o alarme
  if (!deveAlarmar()) pararAlarme();

  const ativos = listaAlertas.filter(a => !a.reconhecido).length;
  if (ativos > 0) {
    badge.style.display = 'inline-block';
    badge.textContent = ativos;
  } else {
    badge.style.display = 'none';
  }

  // Tabela resumida do Dashboard
  if (listaAlertas.length === 0) {
    tbodyDash.innerHTML = `
      <tr>
        <td><span class="alerta-badge info">i</span></td>
        <td>Nenhum alerta registrado</td>
        <td>--/--/---- - --:--:--</td>
        <td><span class="status-pill ok">Normal</span></td>
      </tr>`;
  } else {
    tbodyDash.innerHTML = '';
    listaAlertas.slice(0, 4).forEach(a => {
      const classePill = a.reconhecido ? 'ok' : (a.tipo === 'crit' ? 'ativo' : 'warn');
      const textoStatus = a.reconhecido ? 'Resolvido' : 'Ativo';
      tbodyDash.innerHTML += `
        <tr>
          <td><span class="alerta-badge ${a.tipo}">▲</span></td>
          <td>${a.mensagem} (${a.temperatura.toFixed(1)}°C)</td>
          <td>${a.dataHora}</td>
          <td><span class="status-pill ${classePill}">${textoStatus}</span></td>
        </tr>
      `;
    });
  }

  // Tabela completa da aba Alertas
  if (listaAlertas.length === 0) {
    tbodyFull.innerHTML = '<tr><td colspan="6" class="tabela-vazia">Nenhum alerta registrado.</td></tr>';
    return;
  }

  tbodyFull.innerHTML = '';
  listaAlertas.forEach(a => {
    const classePill = a.reconhecido ? 'ok' : (a.tipo === 'crit' ? 'ativo' : 'warn');
    const textoStatus = a.reconhecido ? 'Reconhecido' : 'Pendente';
    const botaoAcao = a.reconhecido
      ? '<span class="neutral-text">Concluído</span>'
      : `<button class="btn-mini" onclick="reconhecerAlerta(${a.id})">Reconhecer</button>`;

    tbodyFull.innerHTML += `
      <tr>
        <td><span class="alerta-badge ${a.tipo}">▲</span></td>
        <td>${a.mensagem}</td>
        <td><strong>${a.temperatura.toFixed(1)} °C</strong></td>
        <td>${a.dataHora}</td>
        <td><span class="status-pill ${classePill}">${textoStatus}</span></td>
        <td>${botaoAcao}</td>
      </tr>
    `;
  });
}

// =========================================================
// 8. CONFIGURAÇÕES DO SISTEMA
// =========================================================
function mostrarFeedback(texto, ok = true) {
  const feedback = document.getElementById('cfg-feedback');
  feedback.style.color = ok ? 'var(--green)' : 'var(--red)';
  feedback.textContent = texto;
  setTimeout(() => feedback.textContent = '', 3000);
}

function atualizarRotuloSetpoints() {
  document.getElementById('sys-setpoints-label').textContent = `${TEMP_ATENCAO}°C / ${TEMP_CRITICA}°C`;
}

function salvarConfiguracoes() {
  const novaAtencao = parseFloat(document.getElementById('cfg-atencao').value);
  const novaCritica = parseFloat(document.getElementById('cfg-critica').value);
  const novoIntervalo = parseInt(document.getElementById('cfg-intervalo').value, 10);

  if (isNaN(novaAtencao) || isNaN(novaCritica) || isNaN(novoIntervalo)) {
    mostrarFeedback('Preencha todos os campos com números válidos.', false);
    return;
  }
  if (novaAtencao >= novaCritica) {
    mostrarFeedback('A temperatura de Atenção deve ser menor que a Crítica.', false);
    return;
  }
  if (novoIntervalo < 1 || novoIntervalo > 60) {
    mostrarFeedback('O intervalo deve ficar entre 1 e 60 segundos.', false);
    return;
  }

  TEMP_ATENCAO = novaAtencao;
  TEMP_CRITICA = novaCritica;
  intervaloMs = novoIntervalo * 1000;

  atualizarRotuloSetpoints();
  salvarCfgLocal();

  clearInterval(timerFirebase);
  timerFirebase = setInterval(buscarDadosFirebase, intervaloMs);

  mostrarFeedback('Parâmetros aplicados com sucesso!');
}

function restaurarPadrao() {
  document.getElementById('cfg-atencao').value = PADRAO.atencao;
  document.getElementById('cfg-critica').value = PADRAO.critica;
  document.getElementById('cfg-intervalo').value = PADRAO.intervaloSeg;
  definirSom(PADRAO.som, false);
  definirSalvarNuvem(PADRAO.nuvem, false);
  salvarConfiguracoes();
}

// Preenche a tela com as preferências carregadas do navegador
function aplicarCfgNaTela() {
  document.getElementById('cfg-atencao').value = TEMP_ATENCAO;
  document.getElementById('cfg-critica').value = TEMP_CRITICA;
  document.getElementById('cfg-intervalo').value = intervaloMs / 1000;
  atualizarRotuloSetpoints();
  definirSom(somAtivo, false);
  definirSalvarNuvem(salvarNuvem, false);
}

// =========================================================
// 9. FIREBASE: LEITURA ATUAL + HISTÓRICO NA NUVEM
// =========================================================
const FIREBASE_BASE = "https://motorguard-senai-default-rtdb.firebaseio.com";
const FIREBASE_URL = `${FIREBASE_BASE}/leitura.json`;      // leitura em tempo real (enviada pelo sensor)
const FIREBASE_HIST = `${FIREBASE_BASE}/historico.json`;   // histórico gravado por este painel
const MAX_CARGA_NUVEM = 500;                               // quantas leituras recentes carregar ao abrir o site

let ultimaGravacao = { temp: null, ts: 0 };

function statusNuvem(texto, classe) {
  const el = document.getElementById('sys-nuvem-status');
  el.textContent = texto;
  el.className = classe;
}

function definirSalvarNuvem(ativo, persistir = true) {
  salvarNuvem = ativo;
  document.getElementById('cfg-nuvem').checked = ativo;
  if (!ativo) statusNuvem('Desativado', 'neutral-text');
  else statusNuvem('Aguardando...', 'neutral-text');
  if (persistir) salvarCfgLocal();
}

function definirConexao(online) {
  const topbar = document.getElementById('topbar-conn');
  const dot = document.getElementById('sidebar-dot');
  const sysConn = document.getElementById('sys-conn-status');

  topbar.classList.toggle('offline', !online);
  dot.classList.toggle('offline', !online);
  document.getElementById('topbar-conn-text').textContent = online ? 'Conectado' : 'Desconectado';
  document.getElementById('sidebar-conn-text').textContent = online ? 'Online' : 'Offline';
  document.getElementById('sidebar-conn-text').parentElement.classList.toggle('offline', !online);
  sysConn.textContent = online ? 'Estável (Nuvem)' : 'Reconectando...';
  sysConn.className = online ? 'green-text' : 'red-text';
  trocarIcone('topbar-conn-icon', online ? 'wifi' : 'wifi-off');
}

async function buscarDadosFirebase() {
  try {
    const resposta = await fetch(FIREBASE_URL);
    if (!resposta.ok) throw new Error(`HTTP ${resposta.status}`);
    const dados = await resposta.json();

    if (dados && dados.temperatura !== undefined) {
      receberDadosSensor(parseFloat(dados.temperatura), 'sensor');
      definirConexao(true);
    }
  } catch (erro) {
    console.error("Erro ao ler Firebase:", erro);
    definirConexao(false);
  }
}

// Grava a leitura no histórico da nuvem (ignora repetições do mesmo valor em menos de 10 s)
async function salvarLeituraNuvem(reg) {
  if (!salvarNuvem) return;
  if (ultimaGravacao.temp === reg.temperatura && reg.ts - ultimaGravacao.ts < 10000) return;
  ultimaGravacao = { temp: reg.temperatura, ts: reg.ts };

  try {
    const resposta = await fetch(FIREBASE_HIST, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ts: reg.ts,
        temperatura: reg.temperatura,
        status: reg.status,
        cooler: reg.cooler
      })
    });
    if (!resposta.ok) throw new Error(`HTTP ${resposta.status}`);
    statusNuvem('Ativo', 'green-text');
  } catch (erro) {
    console.error('Erro ao salvar histórico na nuvem:', erro);
    statusNuvem('Erro ao salvar', 'red-text');
  }
}

// Ao abrir o site, recupera as últimas leituras gravadas
async function carregarHistoricoNuvem() {
  if (!salvarNuvem) return;
  try {
    const url = `${FIREBASE_HIST}?orderBy=${encodeURIComponent('"$key"')}&limitToLast=${MAX_CARGA_NUVEM}`;
    const resposta = await fetch(url);
    if (!resposta.ok) throw new Error(`HTTP ${resposta.status}`);
    const dados = await resposta.json();

    statusNuvem('Ativo', 'green-text');
    if (!dados) return;

    // As chaves do Firebase (push) já são cronológicas
    const registros = Object.keys(dados).sort()
      .map(k => dados[k])
      .filter(d => d && d.ts && !isNaN(parseFloat(d.temperatura)));

    registros.forEach(d => {
      historicoCompleto.unshift({
        id: ++contadorLeituras,
        ts: d.ts,
        dataHora: formatarDataHora(d.ts),
        temperatura: parseFloat(d.temperatura),
        status: d.status || 'NORMAL',
        cooler: d.cooler || '--'
      });
    });

    if (registros.length > 0) {
      const ultimo = registros[registros.length - 1];
      ultimaGravacao = { temp: parseFloat(ultimo.temperatura), ts: ultimo.ts };
    }

    atualizarEstatisticas();
    renderizarHistoricoCompleto();
    atualizarGraficos();
  } catch (erro) {
    console.error('Erro ao carregar histórico da nuvem:', erro);
    statusNuvem('Erro ao carregar', 'red-text');
  }
}

// =========================================================
// 10. INICIALIZAÇÃO
// =========================================================
carregarCfgLocal();
aplicarCfgNaTela();
renderizarAlertas();
renderizarHistoricoCompleto();

(async function iniciar() {
  await carregarHistoricoNuvem();
  buscarDadosFirebase();
  if (!timerFirebase) timerFirebase = setInterval(buscarDadosFirebase, intervaloMs);
})();