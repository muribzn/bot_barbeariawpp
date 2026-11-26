let digitando = false;

document.getElementById('msgBot').addEventListener('focus', () => digitando = true);
document.getElementById('msgBot').addEventListener('blur', () => digitando = false);
document.getElementById('msgCampanha').addEventListener('focus', () => digitando = true);
document.getElementById('msgCampanha').addEventListener('blur', () => digitando = false);

window.onStatusAtualizado = function (data) {
    if (!digitando) {
        document.getElementById('msgBot').value = data.msgBot;
        document.getElementById('msgCampanha').value = data.msgCampanha;
    }

    if (data.campanhaRodando) {
        mostrarProgressoCampanha();
    }

    atualizarAvisoPausaSeguranca(data);

    const qrBox = document.getElementById('qrBox');
    const qrImage = document.getElementById('qrImage');
    if (data.qrCode) {
        qrImage.src = data.qrCode;
        qrBox.hidden = false;
    } else {
        qrBox.hidden = true;
        qrImage.src = '';
    }
};

function atualizarAvisoPausaSeguranca(data) {
    const aviso = document.getElementById('avisoPausaDashboard');
    const status = document.getElementById('statusPausaSeguranca');

    if (!data.ultimaPausaSeguranca) {
        aviso.hidden = true;
        return;
    }

    aviso.hidden = false;
    document.getElementById('dataPausaSeguranca').textContent =
        new Date(data.ultimaPausaSeguranca).toLocaleString('pt-BR');

    if (data.respostaAutomaticaPausada && data.pausaSegurancaAte) {
        const segundos = Math.max(0, Math.ceil((data.pausaSegurancaAte - Date.now()) / 1000));
        const minutosRestantes = String(Math.floor(segundos / 60)).padStart(2, '0');
        const segundosRestantes = String(segundos % 60).padStart(2, '0');
        const horarioRetomada = new Date(data.pausaSegurancaAte).toLocaleTimeString('pt-BR');

        status.textContent =
            `Respostas automáticas pausadas. Retomada prevista às ${horarioRetomada} (em ${minutosRestantes}:${segundosRestantes}).`;
    } else if (data.ultimaRetomadaSeguranca) {
        status.textContent =
            `Respostas automáticas retomadas automaticamente às ${new Date(data.ultimaRetomadaSeguranca).toLocaleTimeString('pt-BR')}.`;
    } else {
        status.textContent = 'Respostas automáticas liberadas no momento.';
    }
    status.classList.toggle('pause-resumed', !data.respostaAutomaticaPausada);
}

async function ligarBot() {
    conectando = true;
    try {
        const res = await fetch('/api/bot/iniciar', { method: 'POST' });
        const data = await res.json();
        toast(data.mensagem, res.ok ? 'success' : 'error');
    } catch (e) {
        toast('Erro de conexão ao iniciar o bot.', 'error');
    }
    atualizarStatus();
}

async function reiniciarBot() {
    if (!confirm('Deseja reiniciar o serviço do bot? A conexão do WhatsApp será refeita e qualquer campanha em andamento será interrompida.')) return;

    const botao = document.getElementById('btnReiniciarBot');
    botao.disabled = true;

    try {
        const res = await fetch('/api/bot/reiniciar', { method: 'POST' });
        const data = await res.json();
        toast(data.mensagem, res.ok ? 'success' : 'error');
    } catch (e) {
        toast('Não foi possível confirmar o reinício do serviço.', 'error');
    } finally {
        setTimeout(() => {
            botao.disabled = false;
        }, 5000);
    }
}

async function salvarMensagem(tipo) {
    const texto = tipo === 'bot'
        ? document.getElementById('msgBot').value
        : document.getElementById('msgCampanha').value;

    try {
        const res = await fetch('/api/mensagem/salvar', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ tipo, texto })
        });
        const data = await res.json();

        if (res.ok) {
            toast(data.mensagem || 'Mensagem salva com sucesso!', 'success');
        } else {
            toast(data.mensagem || 'Não foi possível salvar a mensagem.', 'error');
        }
    } catch (e) {
        toast('Erro de conexão ao salvar a mensagem.', 'error');
    }
}

document.getElementById('inputCsv').addEventListener('change', async (event) => {
    const arquivo = event.target.files[0];
    if (!arquivo) return;

    document.getElementById('csvFileName').textContent = arquivo.name;

    try {
        const conteudo = await arquivo.text();
        const res = await fetch('/api/clientes/importar', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ conteudo })
        });
        const data = await res.json();
        toast(data.mensagem, res.ok ? 'success' : 'error');
    } catch (e) {
        toast('Erro ao importar o arquivo CSV.', 'error');
    } finally {
        event.target.value = '';
    }
});

async function iniciarCampanha() {
    if (!confirm('Deseja realmente iniciar os disparos para a lista do CSV?')) return;

    try {
        const res = await fetch('/api/campanha/iniciar', { method: 'POST' });
        const data = await res.json();
        toast(data.mensagem, res.ok ? 'success' : 'error');

        if (res.ok) {
            mostrarProgressoCampanha();
        }
    } catch (e) {
        toast('Erro de conexão ao iniciar a campanha.', 'error');
    }
}

let progressoInterval = null;

function mostrarProgressoCampanha() {
    const card = document.getElementById('campanhaProgressoCard');

    if (!card.hidden && progressoInterval) return;

    card.hidden = false;
    card.scrollIntoView({ behavior: 'smooth', block: 'nearest' });

    atualizarProgressoCampanha();
    if (progressoInterval) clearInterval(progressoInterval);
    progressoInterval = setInterval(atualizarProgressoCampanha, 2000);
}

async function atualizarProgressoCampanha() {
    try {
        const res = await fetch('/api/campanha/progresso');
        const data = await res.json();

        const total = data.total || 0;
        const enviados = data.enviados || 0;
        const erros = data.erros || 0;
        const feitos = enviados + erros;
        const pct = total > 0 ? Math.round((feitos / total) * 100) : 0;

        document.getElementById('campanhaProgressoFill').style.width = pct + '%';
        document.getElementById('campanhaEnviados').textContent = enviados;
        document.getElementById('campanhaErros').textContent = erros;
        document.getElementById('campanhaTotal').textContent = total;

        const desc = document.getElementById('campanhaProgressoDesc');
        desc.classList.toggle('card-desc-danger', !!data.interrompida);

        if (!data.rodando && data.interrompida) {
            desc.textContent = '⚠️ Campanha interrompida por segurança: muitos erros seguidos (possível bloqueio do WhatsApp).';
            clearInterval(progressoInterval);
            progressoInterval = null;
        } else if (!data.rodando && total > 0) {
            desc.textContent = 'Campanha concluída!';
            clearInterval(progressoInterval);
            progressoInterval = null;
        } else if (data.atual) {
            desc.textContent = `Enviando para ${data.atual}...`;
        } else {
            desc.textContent = 'Preparando disparos...';
        }
    } catch (e) {
        console.error(e);
    }
}

async function carregarDashboard() {
    try {
        const res = await fetch('/api/dashboard');
        const data = await res.json();

        document.getElementById('statHoje').textContent = data.respostasAutomaticas.hoje;
        document.getElementById('statTotal').textContent = data.respostasAutomaticas.total;
        document.getElementById('statContatos').textContent = data.contatosUnicos;
        document.getElementById('statCampanha').textContent = `${data.campanha.enviados} / ${data.campanha.erros}`;

        const avisoPausa = document.getElementById('avisoPausaDashboard');
        if (data.ultimaPausaSeguranca) {
            avisoPausa.hidden = false;
            document.getElementById('dataPausaSeguranca').textContent =
                new Date(data.ultimaPausaSeguranca).toLocaleString('pt-BR');
        } else {
            avisoPausa.hidden = true;
        }

        renderizarGrafico(data.serieDiaria);
    } catch (e) {
        console.error(e);
    }
}

function renderizarGrafico(serie) {
    const maximo = Math.max(1, ...serie.map(d => d.total));
    const barrasEl = document.getElementById('chartBarras');
    const labelsEl = document.getElementById('chartLabels');

    barrasEl.innerHTML = '';
    labelsEl.innerHTML = '';

    serie.forEach(({ dia, total }) => {
        const altura = Math.round((total / maximo) * 100);
        const diaMes = String(new Date(dia + 'T00:00:00').getDate()).padStart(2, '0');

        const col = document.createElement('div');
        col.className = 'chart-bar-col';

        const valor = document.createElement('span');
        valor.className = 'chart-bar-value';
        valor.textContent = total > 0 ? total : '';

        const barra = document.createElement('div');
        barra.className = 'chart-bar';
        barra.style.height = altura + '%';
        barra.title = `${diaMes}: ${total} atendimento${total === 1 ? '' : 's'}`;

        col.append(valor, barra);
        barrasEl.appendChild(col);

        const labelCol = document.createElement('div');
        labelCol.className = 'chart-label-col';
        labelCol.textContent = diaMes;
        labelsEl.appendChild(labelCol);
    });
}

function agendarDashboard() {
    setTimeout(async () => {
        await carregarDashboard();
        agendarDashboard();
    }, 30000);
}

carregarDashboard();
agendarDashboard();
