let conectando = false;
let pausaSegurancaNotificada = null;
let retomadaSegurancaNotificada = null;
window.onStatusAtualizado = null;

function aplicarTema(tema) {
    if (tema) {
        document.documentElement.dataset.theme = tema;
    } else {
        delete document.documentElement.dataset.theme;
    }

    const escuro = tema
        ? tema === 'dark'
        : window.matchMedia('(prefers-color-scheme: dark)').matches;

    document.getElementById('iconeSol').hidden = escuro;
    document.getElementById('iconeLua').hidden = !escuro;
}

function alternarTema() {
    const atual = document.documentElement.dataset.theme
        || (window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
    const novo = atual === 'dark' ? 'light' : 'dark';

    localStorage.setItem('tema', novo);
    aplicarTema(novo);
}

function toast(mensagem, tipo = 'success') {
    const container = document.getElementById('toastContainer');
    const el = document.createElement('div');
    el.className = `toast ${tipo === 'error' ? 'error' : ''}`.trim();
    el.textContent = mensagem;
    container.appendChild(el);

    setTimeout(() => {
        el.classList.add('fade-out');
        el.addEventListener('animationend', () => el.remove());
    }, 3500);
}

async function atualizarStatus() {
    try {
        const res = await fetch('/api/dados');
        const data = await res.json();

        const statusElem = document.getElementById('botStatus');
        const statusDot = document.getElementById('statusDot');

        let texto = data.statusTexto;
        if (data.campanhaRodando) {
            texto += ' (🚀 Campanha em andamento...)';
        }
        if (data.respostaAutomaticaPausada) {
            texto += ' ⚠️ Resposta automática pausada por segurança!';
            if (data.ultimaPausaSeguranca !== pausaSegurancaNotificada) {
                pausaSegurancaNotificada = data.ultimaPausaSeguranca;
                const retomada = new Date(data.pausaSegurancaAte).toLocaleTimeString('pt-BR');
                toast(`Respostas automáticas pausadas por segurança. Retomada automática prevista às ${retomada}.`, 'error');
            }
        } else if (
            data.ultimaRetomadaSeguranca
            && data.ultimaRetomadaSeguranca !== retomadaSegurancaNotificada
            && data.ultimaPausaSeguranca === pausaSegurancaNotificada
        ) {
            retomadaSegurancaNotificada = data.ultimaRetomadaSeguranca;
            toast('Respostas automáticas retomadas após a pausa de segurança.', 'success');
        }
        statusElem.innerText = texto;
        statusDot.classList.toggle('online', !!data.botConectado);

        if (data.botConectado) {
            conectando = false;
        }

        if (typeof window.onStatusAtualizado === 'function') {
            window.onStatusAtualizado(data);
        }
    } catch (e) {
        console.error(e);
    }
}

async function encerrarBot() {
    if (!confirm('Deseja realmente encerrar o bot?')) return;

    conectando = false;

    try {
        const res = await fetch('/api/bot/encerrar', { method: 'POST' });
        const data = await res.json();
        toast(data.mensagem, res.ok ? 'success' : 'error');
    } catch (e) {
        toast('Erro de conexão ao encerrar o bot.', 'error');
    }
    atualizarStatus();
}

function agendarStatus() {
    setTimeout(async () => {
        await atualizarStatus();
        agendarStatus();
    }, conectando ? 1000 : 3000);
}

aplicarTema(localStorage.getItem('tema'));
atualizarStatus();
agendarStatus();
