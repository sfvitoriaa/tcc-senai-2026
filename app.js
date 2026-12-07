lucide.createIcons();

// =========================================================
// CONSTANTES (iguais às do código do Arduino)
// =========================================================
const PADRAO = { atencao: 28.0, critica: 31.0 };
let TEMP_ATENCAO = PADRAO.atencao;   // desliga o motor e liga o cooler
let TEMP_CRITICA = PADRAO.critica;   // mantém o cooler e dispara o buzzer
const INTERVALO_LEITURA_MS = 2000;   // delay(2000) do Arduino

let somAtivo = true;
let segundosUptime = 0;
let ultimoEstado = 'NORMAL';         // usado só para registrar os alertas
let contadorAlertas = 0;
let contadorLeituras = 0;

const MAX_MEMORIA = 5000;            // máximo de leituras guardadas na memória
const historicoCompleto = [];
const listaAlertas = [];

// Período exibido em cada gráfico, em minutos (0 = tudo)
const periodoGrafico = { dash: 5, grafico: 15 };
let corteGrafico = 0;                // "Limpar gráfico" só mostra pontos depois deste instante

// Sensor DHT11 simulado
const sim = {
  modo: 'manual',                    // 'manual' ou 'auto'
  temp: 25.0,
  umid: 60,
  falhaSensor: false,
  autoRodando: true,
  velocidade: 1,
  fase: 'subindo',                   // subindo | pico | descendo | base
  espera: 0
};

// Estado das saídas do Arduino
const hw = {
  ledVerde: false,
  ledAmarelo: false,
  ledVermelho: false,
  rele: false,                       // true = relé acionado (pino em LOW): motor parado, cooler ligado
  buzzer: false
};

// Variáveis do loop() do Arduino
let ultimaTempArduino = -999.0;
let ultimoStatusArduino = '';
let placaPronta = false;
let tokenPlaca = 0;
let timerLeitura = null;
let timerLeituraManual = null;

const SUBTITULOS_ABAS = {
  dashboard: 'Visão geral em tempo real do motor',
  simulador: 'Simule o sensor e veja o circuito do Arduino reagir',
  grafico: 'Análise térmica detalhada e indicadores estatísticos',
  historico: 'Base completa de leituras registradas pelo sensor',
  alertas: 'Gerenciamento e reconhecimento de alarmes industriais',
  configuracoes: 'Ajuste dos setpoints e do buzzer',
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

function arredondar1(v) {
  return Math.round(v * 10) / 10;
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
// 3. GRÁFICOS COM SELETOR DE PERÍODO E LINHAS DOS SETPOINTS
// =========================================================
function criarConfigGrafico(ctx) {
  const gradiente = ctx.createLinearGradient(0, 0, 0, 260);
  gradiente.addColorStop(0, 'rgba(56, 189, 248, 0.35)');
  gradiente.addColorStop(1, 'rgba(56, 189, 248, 0.0)');

  return new Chart(ctx, {
    type: 'line',
    data: {
      labels: [],
      datasets: [
        {
          label: 'Temperatura (°C)',
          data: [],
          borderColor: '#38bdf8',
          backgroundColor: gradiente,
          borderWidth: 2,
          pointRadius: 3,
          pointBackgroundColor: '#38bdf8',
          fill: true,
          tension: 0.35
        },
        {
          label: 'Atenção',
          data: [],
          borderColor: '#eab308',
          borderWidth: 1.5,
          borderDash: [6, 4],
          pointRadius: 0,
          fill: false
        },
        {
          label: 'Crítica',
          data: [],
          borderColor: '#ef4444',
          borderWidth: 1.5,
          borderDash: [6, 4],
          pointRadius: 0,
          fill: false
        }
      ]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      animation: false,
      plugins: {
        legend: { display: true, labels: { color: '#8b9bb4', boxWidth: 14, font: { size: 11 } } }
      },
      scales: {
        x: { grid: { display: false }, ticks: { color: '#8b9bb4', font: { size: 11 }, maxTicksLimit: 8 } },
        y: { suggestedMin: 15, suggestedMax: 40, grid: { color: 'rgba(255,255,255,0.05)' }, ticks: { color: '#8b9bb4', font: { size: 11 } } }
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
  return d.toLocaleTimeString('pt-BR', {
    hour: '2-digit',
    minute: '2-digit',
    second: comSegundos ? '2-digit' : undefined
  });
}

function atualizarGrafico(chart, minutos) {
  let pts = pontosDoPeriodo(minutos);

  // Em períodos longos reduz a quantidade de pontos para o gráfico ficar leve
  const MAX_PONTOS = 150;
  if (pts.length > MAX_PONTOS) {
    const passo = Math.ceil(pts.length / MAX_PONTOS);
    pts = pts.filter((_, i) => i % passo === 0 || i === pts.length - 1);
  }

  const ds = chart.data.datasets;
  chart.data.labels = pts.map(p => rotuloPonto(p.ts, minutos));
  ds[0].data = pts.map(p => p.temperatura);
  ds[0].pointRadius = pts.length > 60 ? 0 : 3;
  ds[1].data = pts.map(() => TEMP_ATENCAO);
  ds[1].label = `Atenção (${TEMP_ATENCAO}°C)`;
  ds[2].data = pts.map(() => TEMP_CRITICA);
  ds[2].label = `Crítica (${TEMP_CRITICA}°C)`;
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
// 4. SOM DO BUZZER (1000 Hz, igual ao tone() do Arduino)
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
  ganho.gain.exponentialRampToValueAtTime(0.12, t0 + 0.02);
  ganho.gain.exponentialRampToValueAtTime(0.0001, t0 + duracao);
  osc.connect(ganho);
  ganho.connect(ctx.destination);
  osc.start(t0);
  osc.stop(t0 + duracao + 0.05);
}

function tocarBuzzer() {
  bip(0, 0.5, 1000);
}

// Toca enquanto o buzzer do Arduino estiver ligado
function atualizarSomBuzzer() {
  if (hw.buzzer && somAtivo) {
    if (!timerAlarme) {
      tocarBuzzer();
      timerAlarme = setInterval(tocarBuzzer, 1000);
    }
  } else if (timerAlarme) {
    clearInterval(timerAlarme);
    timerAlarme = null;
  }
}

function testarAlarme() {
  if (!somAtivo) {
    mostrarFeedback('Ative o som do buzzer para testar.', false);
    return;
  }
  garantirAudio();
  tocarBuzzer();
}

function definirSom(ativo) {
  somAtivo = ativo;
  document.getElementById('cfg-som').checked = ativo;
  trocarIcone('btn-som', ativo ? 'volume-2' : 'volume-x');
  const btn = document.getElementById('btn-som');
  btn.title = ativo ? 'Som do buzzer ligado (clique para silenciar)' : 'Som do buzzer desligado (clique para ativar)';
  btn.classList.toggle('mudo', !ativo);
  atualizarSomBuzzer();
}

function alternarSom() {
  garantirAudio();
  definirSom(!somAtivo);
}

// =========================================================
// 5. BANCADA: LCD, MONITOR SERIAL E CIRCUITO
// =========================================================
function lcdEscrever(linha1, linha2) {
  document.getElementById('lcd-l1').textContent = String(linha1).padEnd(16, ' ').slice(0, 16);
  document.getElementById('lcd-l2').textContent = String(linha2).padEnd(16, ' ').slice(0, 16);
}

function serialPrint(texto, classe = '') {
  const el = document.getElementById('serial-monitor');
  const linha = document.createElement('div');
  linha.className = `serial-linha ${classe}`;
  linha.textContent = texto;
  el.appendChild(linha);
  while (el.children.length > 200) el.removeChild(el.firstChild);
  el.scrollTop = el.scrollHeight;
}

function serialLimpar() {
  document.getElementById('serial-monitor').innerHTML = '';
}

// Atualiza LEDs, relé, motor, cooler e buzzer de acordo com as saídas do Arduino
function renderizarBancada() {
  const motorLigado = !hw.rele;

  document.getElementById('led-verde').classList.toggle('on', hw.ledVerde);
  document.getElementById('led-amarelo').classList.toggle('on', hw.ledAmarelo);
  document.getElementById('led-vermelho').classList.toggle('on', hw.ledVermelho);

  document.getElementById('rele-braco').classList.toggle('acionado', hw.rele);
  document.getElementById('bobina').classList.toggle('acionada', hw.rele);
  document.getElementById('fio-motor').classList.toggle('ativo', motorLigado);
  document.getElementById('fio-cooler').classList.toggle('ativo', hw.rele);

  const rotorMotor = document.getElementById('rotor-motor');
  rotorMotor.classList.toggle('girando', motorLigado);
  rotorMotor.classList.toggle('ligado', motorLigado);
  const rotorCooler = document.getElementById('rotor-cooler');
  rotorCooler.classList.toggle('girando', hw.rele);
  rotorCooler.classList.toggle('ligado', hw.rele);
  document.getElementById('box-motor').classList.toggle('ligado', motorLigado);
  document.getElementById('box-cooler').classList.toggle('ligado', hw.rele);

  document.getElementById('svg-motor-estado').textContent = motorLigado ? 'LIGADO' : 'PARADO';
  document.getElementById('svg-cooler-estado').textContent = hw.rele ? 'LIGADO' : 'DESLIGADO';
  document.getElementById('rele-texto').textContent = hw.rele
    ? 'D7 = LOW → relé acionado: o NC abre (motor para) e o NO fecha (cooler liga)'
    : 'D7 = HIGH → relé em repouso: o NC fica fechado (motor liga) e o NO aberto (cooler desligado)';

  document.getElementById('buzzer').classList.toggle('tocando', hw.buzzer);
  document.getElementById('buzzer-texto').textContent = hw.buzzer ? 'Ligado (1000 Hz)' : 'Desligado';
}

// Destaca a linha da tabela de lógica correspondente ao estado atual
function renderizarLogica(estado) {
  document.querySelectorAll('#tabela-logica tbody tr').forEach(tr => {
    tr.classList.toggle('ativa', tr.dataset.estado === estado);
  });
}

function atualizarLogica() {
  const a = TEMP_ATENCAO, c = TEMP_CRITICA;
  const fmt = v => String(v).replace('.', ',');
  document.getElementById('logica-faixa-normal').textContent = `< ${fmt(a)} °C`;
  document.getElementById('logica-faixa-atencao').textContent = `${fmt(a)} a < ${fmt(c)} °C`;
  document.getElementById('logica-faixa-critico').textContent = `≥ ${fmt(c)} °C`;
}

// =========================================================
// 6. PAINEL (DASHBOARD) E LEITURA DO SENSOR
// =========================================================
const VISUAL_ESTADO = {
  NORMAL:  { texto: 'NORMAL',      cor: 'green',  txt: 'green-text',   desc: 'Motor em operação',                     icone: 'check',          sidebar: 'Em operação' },
  ATENCAO: { texto: 'ATENÇÃO',     cor: 'yellow', txt: 'yellow-text',  desc: 'Motor parado • resfriando',             icone: 'alert-triangle', sidebar: 'Parado • resfriando' },
  CRITICO: { texto: 'CRÍTICO',     cor: 'red',    txt: 'red-text',     desc: 'Motor parado • buzzer ligado',          icone: 'flame',          sidebar: 'Parado • alarme' },
  ERRO:    { texto: 'ERRO SENSOR', cor: 'gray',   txt: 'neutral-text', desc: 'DHT11 sem leitura • motor sem proteção', icone: 'unplug',        sidebar: 'Sem proteção' }
};

let estadoIconeExibido = null;

function posicaoPonteiro(t) {
  const a = TEMP_ATENCAO, c = TEMP_CRITICA;
  const lim = v => Math.min(1, Math.max(0, v));
  if (t < a) return 3 + 22 * lim((t - (a - 10)) / 10);   // verde: normal
  if (t < c) return 25 + 50 * lim((t - a) / (c - a));    // amarelo e laranja: atenção
  return 75 + 20 * lim((t - c) / 5);                     // vermelho: crítico
}

function atualizarPainel(estado, temperatura, umidade) {
  const v = VISUAL_ESTADO[estado];

  document.getElementById('temp-atual').textContent = temperatura === null ? '--.-' : temperatura.toFixed(1);
  document.getElementById('sys-umidade').textContent = umidade === null ? '-- %' : `${umidade.toFixed(0)} %`;

  document.getElementById('status-icon-bg').className = `icon-circle ${v.cor}`;
  const statusTexto = document.getElementById('status-motor-texto');
  statusTexto.className = `kpi-status ${v.txt}`;
  statusTexto.textContent = v.texto;
  document.getElementById('status-motor-desc').textContent = v.desc;

  const coolerLigado = hw.rele;
  const coolerTexto = document.getElementById('cooler-texto');
  coolerTexto.className = `kpi-status ${coolerLigado ? 'blue-text' : 'neutral-text'}`;
  coolerTexto.textContent = coolerLigado ? 'LIGADO' : 'DESLIGADO';
  document.getElementById('cooler-desc').textContent = coolerLigado
    ? (estado === 'CRITICO' ? 'Resfriamento + buzzer' : 'Resfriamento ativo')
    : 'Sistema em repouso';
  girarCooler(coolerLigado);

  const nivelTexto = document.getElementById('nivel-texto');
  nivelTexto.className = `nivel-titulo ${v.txt}`;
  nivelTexto.textContent = estado === 'ERRO' ? 'SEM LEITURA' : v.texto;
  if (temperatura !== null) {
    document.getElementById('ponteiro-nivel').style.left = `${posicaoPonteiro(temperatura)}%`;
  }

  // Ícone do status (só recria quando o estado muda)
  if (estadoIconeExibido !== estado) {
    trocarIcone('status-icon-bg', v.icone);
    estadoIconeExibido = estado;
  }

  // Card do motor na barra lateral
  document.getElementById('sidebar-motor-status').dataset.estado = estado;
  document.getElementById('sidebar-motor-texto').textContent = v.sidebar;

  renderizarLogica(estado);
}

// Equivale a uma volta do loop() do Arduino
function lerSensor() {
  if (!placaPronta) return;

  const agora = new Date();
  const horaStr = agora.toLocaleTimeString('pt-BR');
  const dataHoraStr = `${agora.toLocaleDateString('pt-BR')} - ${horaStr}`;
  document.getElementById('sys-last-update').textContent = horaStr;

  // ---- Falha ao ler o DHT11 ----
  if (sim.falhaSensor) {
    if (ultimoStatusArduino !== 'ERRO') {
      serialPrint('[ERRO] Falha ao ler o sensor DHT11 no Pino 2!', 'erro');
      lcdEscrever('Erro Sensor DHT', 'Verifique Pino 2');
      ultimoStatusArduino = 'ERRO';
      hw.rele = false;          // digitalWrite(PINO_RELE, RELE_DESLIGA)
      hw.buzzer = false;        // noTone(PINO_BUZZER)
      renderizarBancada();
      atualizarSomBuzzer();
    }
    if (ultimoEstado !== 'ERRO') {
      registrarAlerta('crit', 'Falha ao ler o sensor DHT11 (Pino 2)', null, dataHoraStr);
      ultimoEstado = 'ERRO';
    }
    atualizarPainel('ERRO', null, null);
    return;
  }

  const temperatura = sim.temp;
  const umidade = sim.umid;

  let estadoAtual;
  let statusSerial;
  let statusLCD;

  if (temperatura < TEMP_ATENCAO) {
    // NORMAL -> motor ligado (NC), cooler desligado (NO)
    estadoAtual = 'NORMAL';
    hw.ledVerde = true; hw.ledAmarelo = false; hw.ledVermelho = false;
    hw.rele = false;
    hw.buzzer = false;
    statusLCD = 'NORMAL | Mot:ON ';
    statusSerial = 'NORMAL  | Motor: LIGADO | Cooler: DESLIGADO';
  } else if (temperatura < TEMP_CRITICA) {
    // ATENÇÃO -> motor parado, cooler ligado
    estadoAtual = 'ATENCAO';
    hw.ledVerde = false; hw.ledAmarelo = true; hw.ledVermelho = false;
    hw.rele = true;
    hw.buzzer = false;
    statusLCD = 'ATENCAO|Cool:ON ';
    statusSerial = 'ATENCAO | Motor: PARADO | Cooler: LIGADO (Resfriando)';
  } else {
    // CRÍTICO -> motor parado, cooler ligado + buzzer
    estadoAtual = 'CRITICO';
    hw.ledVerde = false; hw.ledAmarelo = false; hw.ledVermelho = true;
    hw.rele = true;
    hw.buzzer = true;
    statusLCD = 'CRITICO|Cool:ON!';
    statusSerial = 'CRITICO | Motor: PARADO | Cooler: LIGADO + BUZZER';
  }

  // Alertas (só quando o estado muda)
  if (ultimoEstado === 'ERRO') {
    registrarAlerta('info', 'Leitura do sensor restabelecida', temperatura, dataHoraStr);
  }
  if (estadoAtual === 'ATENCAO' && (ultimoEstado === 'NORMAL' || ultimoEstado === 'ERRO')) {
    registrarAlerta('warn', 'Temperatura em nível de atenção: motor parado e cooler ligado', temperatura, dataHoraStr);
  } else if (estadoAtual === 'CRITICO' && ultimoEstado !== 'CRITICO') {
    registrarAlerta('crit', 'Temperatura crítica detectada: cooler ligado e buzzer ativo', temperatura, dataHoraStr);
  } else if (estadoAtual === 'NORMAL' && (ultimoEstado === 'ATENCAO' || ultimoEstado === 'CRITICO')) {
    registrarAlerta('info', 'Temperatura normalizada: motor religado', temperatura, dataHoraStr);
  }
  ultimoEstado = estadoAtual;

  renderizarBancada();
  atualizarSomBuzzer();

  // O Arduino só atualiza o LCD e o monitor serial quando a temperatura muda 0,5 °C ou o estado muda
  if (Math.abs(temperatura - ultimaTempArduino) >= 0.5 || statusSerial !== ultimoStatusArduino) {
    lcdEscrever(`Temp: ${temperatura.toFixed(1)}°C`, statusLCD);
    serialPrint(`Temp: ${temperatura.toFixed(1)} °C | Umid: ${umidade.toFixed(0)}% | ${statusSerial}`, estadoAtual.toLowerCase());
    ultimaTempArduino = temperatura;
    ultimoStatusArduino = statusSerial;
  }

  atualizarPainel(estadoAtual, temperatura, umidade);

  // Histórico
  const registro = {
    id: ++contadorLeituras,
    ts: agora.getTime(),
    dataHora: dataHoraStr,
    temperatura: temperatura,
    umidade: umidade,
    status: estadoAtual,
    motor: hw.rele ? 'PARADO' : 'LIGADO',
    cooler: hw.rele ? 'LIGADO' : 'DESLIGADO'
  };
  historicoCompleto.unshift(registro);
  if (historicoCompleto.length > MAX_MEMORIA) historicoCompleto.pop();

  // Lista resumida do Dashboard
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
}

// Equivale ao setup() do Arduino (também usado em "Reiniciar placa")
function iniciarPlaca() {
  placaPronta = false;
  const token = ++tokenPlaca;

  serialLimpar();
  serialPrint('====================================================', 'info');
  serialPrint('      MOTORGUARD SENAI - SISTEMA COMPLETO ATIVO     ', 'info');
  serialPrint('  (Atualiza apenas quando houver mudanca de estado) ', 'info');
  serialPrint('====================================================', 'info');

  hw.ledVerde = false; hw.ledAmarelo = false; hw.ledVermelho = false;
  hw.rele = false;
  hw.buzzer = false;
  renderizarBancada();
  atualizarSomBuzzer();

  ultimaTempArduino = -999.0;
  ultimoStatusArduino = '';
  lcdEscrever('MOTORGUARD SENAI', 'Iniciando...');

  setTimeout(() => {
    if (token !== tokenPlaca) return;
    lcdEscrever('', '');
    placaPronta = true;
    lerSensor();
  }, 1500);
}

function reiniciarPlaca() {
  iniciarPlaca();
}

// =========================================================
// 7. SIMULADOR (CONTROLES DO SENSOR)
// =========================================================
function valoresPreset() {
  return {
    normal: arredondar1(TEMP_ATENCAO - 3),
    atencao: arredondar1((TEMP_ATENCAO + TEMP_CRITICA) / 2),
    critico: arredondar1(TEMP_CRITICA + 1.5)
  };
}

function atualizarPresets() {
  const v = valoresPreset();
  const nomes = { normal: 'Normal', atencao: 'Atenção', critico: 'Crítico' };
  document.querySelectorAll('[data-preset]').forEach(btn => {
    const chave = btn.dataset.preset;
    btn.textContent = `${nomes[chave]} (${v[chave].toFixed(1)}°C)`;
  });
}

function aplicarPreset(nome) {
  sim.temp = valoresPreset()[nome];
  if (sim.modo === 'auto') definirModo('manual');
  sincronizarControles();
  lerSensor();
}

function sincronizarControles() {
  const rangeT = document.getElementById('sim-temp-range');
  const numT = document.getElementById('sim-temp-num');
  const rangeU = document.getElementById('sim-umid-range');
  const numU = document.getElementById('sim-umid-num');
  rangeT.value = sim.temp;
  rangeU.value = sim.umid;
  if (document.activeElement !== numT) numT.value = sim.temp.toFixed(1);
  if (document.activeElement !== numU) numU.value = Math.round(sim.umid);
}

// Agrupa várias mudanças seguidas (arrastar o controle) em uma leitura só
function agendarLeitura() {
  if (timerLeituraManual) return;
  timerLeituraManual = setTimeout(() => {
    timerLeituraManual = null;
    lerSensor();
  }, 150);
}

function ligarControles() {
  const rangeT = document.getElementById('sim-temp-range');
  const numT = document.getElementById('sim-temp-num');
  const rangeU = document.getElementById('sim-umid-range');
  const numU = document.getElementById('sim-umid-num');

  rangeT.addEventListener('input', () => {
    sim.temp = parseFloat(rangeT.value);
    numT.value = sim.temp.toFixed(1);
    agendarLeitura();
  });
  numT.addEventListener('input', () => {
    const v = parseFloat(numT.value);
    if (isNaN(v)) return;
    sim.temp = arredondar1(Math.min(50, Math.max(0, v)));
    rangeT.value = sim.temp;
    agendarLeitura();
  });
  rangeU.addEventListener('input', () => {
    sim.umid = parseFloat(rangeU.value);
    numU.value = Math.round(sim.umid);
    agendarLeitura();
  });
  numU.addEventListener('input', () => {
    const v = parseFloat(numU.value);
    if (isNaN(v)) return;
    sim.umid = Math.min(90, Math.max(20, v));
    rangeU.value = sim.umid;
    agendarLeitura();
  });
  // Ao sair do campo, volta a mostrar o valor já ajustado
  numT.addEventListener('blur', sincronizarControles);
  numU.addEventListener('blur', sincronizarControles);
}

const TEXTO_FASE = {
  subindo: 'Temperatura subindo',
  pico: 'Pico de temperatura',
  descendo: 'Temperatura caindo',
  base: 'Temperatura estável'
};

function atualizarFaseTexto() {
  document.getElementById('sim-fase').textContent = TEXTO_FASE[sim.fase] || '';
}

function atualizarBotaoPausa() {
  const btn = document.getElementById('btn-auto-pausa');
  btn.innerHTML = sim.autoRodando
    ? '<i data-lucide="pause"></i> Pausar'
    : '<i data-lucide="play"></i> Continuar';
  lucide.createIcons();
}

function definirModo(modo) {
  sim.modo = modo;
  const auto = modo === 'auto';

  document.getElementById('btn-modo-manual').classList.toggle('active', !auto);
  document.getElementById('btn-modo-auto').classList.toggle('active', auto);
  document.getElementById('sim-auto-box').style.display = auto ? 'block' : 'none';
  ['sim-temp-range', 'sim-temp-num', 'sim-umid-range', 'sim-umid-num'].forEach(id => {
    document.getElementById(id).disabled = auto;
  });

  if (auto) {
    sim.autoRodando = true;
    sim.fase = sim.temp >= TEMP_CRITICA + 2.5 ? 'pico' : 'subindo';
    sim.espera = 4;
    atualizarBotaoPausa();
    atualizarFaseTexto();
  }

  reiniciarTimerLeitura();
  sincronizarControles();
}

function alternarAuto() {
  sim.autoRodando = !sim.autoRodando;
  atualizarBotaoPausa();
}

function mudarVelocidade(valor) {
  sim.velocidade = parseInt(valor, 10) || 1;
  reiniciarTimerLeitura();
}

// Ciclo automático: sobe até passar do crítico, fica no pico, cai até o normal e repete
function avancarAuto() {
  const minimo = TEMP_ATENCAO - 4;
  const pico = TEMP_CRITICA + 2.5;
  const ruido = () => (Math.random() - 0.5) * 0.1;

  if (sim.fase === 'subindo') {
    sim.temp += 0.35 + ruido();
    if (sim.temp >= pico) {
      sim.temp = pico;
      sim.fase = 'pico';
      sim.espera = 4;
    }
  } else if (sim.fase === 'pico') {
    sim.espera--;
    if (sim.espera <= 0) sim.fase = 'descendo';
  } else if (sim.fase === 'descendo') {
    sim.temp -= 0.45 + ruido();
    if (sim.temp <= minimo) {
      sim.temp = minimo;
      sim.fase = 'base';
      sim.espera = 3;
    }
  } else {
    sim.espera--;
    if (sim.espera <= 0) sim.fase = 'subindo';
  }

  sim.temp = arredondar1(sim.temp);
  sim.umid = Math.min(75, Math.max(45, sim.umid + Math.round((Math.random() - 0.5) * 3)));
  atualizarFaseTexto();
  sincronizarControles();
}

function alternarFalhaSensor() {
  sim.falhaSensor = !sim.falhaSensor;
  const btn = document.getElementById('btn-falha');
  btn.classList.toggle('ativa', sim.falhaSensor);
  btn.innerHTML = sim.falhaSensor
    ? '<i data-lucide="plug"></i> Restaurar sensor DHT11'
    : '<i data-lucide="unplug"></i> Simular falha do sensor DHT11';
  lucide.createIcons();
  lerSensor();
}

function tickLeitura() {
  if (sim.modo === 'auto' && sim.autoRodando) avancarAuto();
  lerSensor();
}

function reiniciarTimerLeitura() {
  clearInterval(timerLeitura);
  const ms = sim.modo === 'auto' ? INTERVALO_LEITURA_MS / sim.velocidade : INTERVALO_LEITURA_MS;
  timerLeitura = setInterval(tickLeitura, ms);
}

// =========================================================
// 8. ESTATÍSTICAS, HISTÓRICO E EXPORTAÇÃO CSV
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
    tbody.innerHTML = '<tr><td colspan="7" class="tabela-vazia">Nenhuma leitura encontrada.</td></tr>';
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
      <td>${reg.umidade.toFixed(0)} %</td>
      <td><span class="status-pill ${classePill}">${rotulo}</span></td>
      <td>${reg.motor}</td>
      <td>${reg.cooler}</td>
    `;
    tbody.appendChild(tr);
  });
}

function limparHistorico() {
  if (historicoCompleto.length === 0) return;
  if (!confirm('Deseja apagar todas as leituras do histórico?')) return;

  historicoCompleto.length = 0;
  contadorLeituras = 0;
  corteGrafico = 0;

  document.getElementById('lista-leituras').innerHTML = '<li class="vazio">Aguardando leituras...</li>';
  atualizarEstatisticas();
  renderizarHistoricoCompleto();
  atualizarGraficos();
}

function exportarCSV() {
  if (historicoCompleto.length === 0) return alert('Ainda não há leituras para exportar.');
  let csv = '\uFEFFID;Data_Hora;Temperatura_C;Umidade_%;Status;Motor;Cooler\n';
  historicoCompleto.forEach(r => {
    csv += `${r.id};${r.dataHora};${r.temperatura.toFixed(1).replace('.', ',')};${r.umidade.toFixed(0)};${r.status};${r.motor};${r.cooler}\n`;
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
// 9. GESTÃO DE ALERTAS
// =========================================================
function registrarAlerta(tipo, mensagem, temp, dataHora) {
  listaAlertas.unshift({
    id: ++contadorAlertas,
    tipo,
    mensagem,
    temperatura: temp,
    dataHora,
    reconhecido: tipo === 'info'   // avisos informativos não precisam ser reconhecidos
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
  renderizarAlertas();
}

function renderizarAlertas() {
  const tbodyDash = document.getElementById('tabela-alertas-body');
  const tbodyFull = document.getElementById('tabela-alertas-completa');
  const badge = document.getElementById('badge-alertas');

  const ativos = listaAlertas.filter(a => !a.reconhecido).length;
  if (ativos > 0) {
    badge.style.display = 'inline-block';
    badge.textContent = ativos;
  } else {
    badge.style.display = 'none';
  }

  const simbolo = a => (a.tipo === 'info' ? 'i' : '▲');
  const tempTexto = a => (a.temperatura === null ? '--' : `${a.temperatura.toFixed(1)} °C`);
  const pillClasse = a => (a.tipo === 'info' || a.reconhecido ? 'ok' : (a.tipo === 'crit' ? 'ativo' : 'warn'));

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
      const textoStatus = a.tipo === 'info' ? 'Informativo' : (a.reconhecido ? 'Resolvido' : 'Ativo');
      const sufixo = a.temperatura === null ? '' : ` (${a.temperatura.toFixed(1)}°C)`;
      tbodyDash.innerHTML += `
        <tr>
          <td><span class="alerta-badge ${a.tipo}">${simbolo(a)}</span></td>
          <td>${a.mensagem}${sufixo}</td>
          <td>${a.dataHora}</td>
          <td><span class="status-pill ${pillClasse(a)}">${textoStatus}</span></td>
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
    const textoStatus = a.tipo === 'info' ? 'Informativo' : (a.reconhecido ? 'Reconhecido' : 'Pendente');
    let botaoAcao;
    if (a.tipo === 'info') botaoAcao = '<span class="neutral-text">—</span>';
    else if (a.reconhecido) botaoAcao = '<span class="neutral-text">Concluído</span>';
    else botaoAcao = `<button class="btn-mini" onclick="reconhecerAlerta(${a.id})">Reconhecer</button>`;

    tbodyFull.innerHTML += `
      <tr>
        <td><span class="alerta-badge ${a.tipo}">${simbolo(a)}</span></td>
        <td>${a.mensagem}</td>
        <td><strong>${tempTexto(a)}</strong></td>
        <td>${a.dataHora}</td>
        <td><span class="status-pill ${pillClasse(a)}">${textoStatus}</span></td>
        <td>${botaoAcao}</td>
      </tr>
    `;
  });
}

// =========================================================
// 10. CONFIGURAÇÕES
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

  if (isNaN(novaAtencao) || isNaN(novaCritica)) {
    mostrarFeedback('Preencha os dois campos com números válidos.', false);
    return;
  }
  if (novaAtencao >= novaCritica) {
    mostrarFeedback('A temperatura de Atenção deve ser menor que a Crítica.', false);
    return;
  }
  if (novaAtencao < 0 || novaCritica > 60) {
    mostrarFeedback('Use valores entre 0 e 60 °C.', false);
    return;
  }

  TEMP_ATENCAO = novaAtencao;
  TEMP_CRITICA = novaCritica;

  atualizarRotuloSetpoints();
  atualizarLogica();
  atualizarPresets();
  mostrarFeedback('Parâmetros aplicados com sucesso!');
  lerSensor();
}

function restaurarPadrao() {
  document.getElementById('cfg-atencao').value = PADRAO.atencao;
  document.getElementById('cfg-critica').value = PADRAO.critica;
  salvarConfiguracoes();
}

// =========================================================
// 11. INICIALIZAÇÃO
// =========================================================
ligarControles();
atualizarRotuloSetpoints();
atualizarLogica();
atualizarPresets();
sincronizarControles();
renderizarAlertas();
renderizarHistoricoCompleto();
definirSom(true);
iniciarPlaca();
reiniciarTimerLeitura();