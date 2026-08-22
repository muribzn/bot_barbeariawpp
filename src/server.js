const express = require('express');
const wppconnect = require('@wppconnect-team/wppconnect');
const fs = require('fs');
const path = require('path');
const { exec } = require('child_process');
const { dispararCampanha, getProgresso } = require('./campanha');
const { registrarEvento, obterResumo } = require('./stats');
const { buscarNegocios } = require('./prospeccao');
const crm = require('./crm');

const ROOT_DIR = path.resolve(__dirname, '..');
const PUBLIC_DIR = path.join(ROOT_DIR, 'public');
const DATA_DIR = path.join(ROOT_DIR, 'data');
const TOKENS_DIR = path.join(ROOT_DIR, 'tokens');
const MENSAGEM_PATH = path.join(DATA_DIR, 'mensagem.txt');
const MENSAGEM_CAMPANHA_PATH = path.join(DATA_DIR, 'mensagemCampanha.txt');
const CLIENTES_PATH = path.join(DATA_DIR, 'clientes.csv');
const SESSION_NAME = process.env.WPP_SESSION || 'barbearia';

const app = express();
app.use(express.json({ limit: '5mb' }));
app.use(express.static(PUBLIC_DIR));

const COOLDOWN = 10 * 60 * 1000;
const respondidos = {};

// Tipos de mensagem que representam conteúdo real (ignora notificações, chamadas, etc.)
const TIPOS_MENSAGEM_VALIDOS = new Set([
    'chat', 'image', 'video', 'audio', 'ptt', 'sticker', 'document',
    'location', 'vcard', 'multi_vcard'
]);

let clientInstance = null;
let statusTexto = 'Desconectado';
let campanhaEmAndamento = false;
let qrCodeAtual = null;

// Encerra tudo se o painel parar de dar sinal de vida (aba fechada)
let ultimoHeartbeat = Date.now();
const HEARTBEAT_TIMEOUT = 40000;
let encerrando = false;

async function encerrarTudo(motivo) {
    if (encerrando) return;
    encerrando = true;

    console.log(`🔒 ${motivo} Encerrando WhatsApp e finalizando o processo...`);

    if (clientInstance) {
        try {
            registrarEvento('desconexao');
            await clientInstance.close();
        } catch (e) {
            console.log('Erro ao encerrar o WhatsApp:', e);
        }
    }

    process.exit(0);
}

setInterval(() => {
    if (Date.now() - ultimoHeartbeat > HEARTBEAT_TIMEOUT) {
        encerrarTudo('Painel fechado.');
    }
}, 5000);

process.on('SIGINT', () => encerrarTudo('Processo interrompido (Ctrl+C).'));
process.on('SIGTERM', () => encerrarTudo('Processo finalizado.'));

// Garante que os arquivos existam
if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
if (!fs.existsSync(MENSAGEM_PATH)) fs.writeFileSync(MENSAGEM_PATH, 'Olá! Como posso te ajudar?');
if (!fs.existsSync(MENSAGEM_CAMPANHA_PATH)) fs.writeFileSync(MENSAGEM_CAMPANHA_PATH, 'Olá! Temos uma promoção especial hoje.');

// --- ROTAS DA API ---

app.get('/api/dados', async (req, res) => {
    ultimoHeartbeat = Date.now();
    let conectado = false;

    if (clientInstance) {
        try {
            conectado = await clientInstance.isConnected();
            statusTexto = conectado ? 'Conectado e Pronto!' : 'Conectando...';
            if (conectado) qrCodeAtual = null;
        } catch (e) {
            conectado = false;
            statusTexto = 'Desconectado';
        }
    }

    res.json({
        msgBot: fs.readFileSync(MENSAGEM_PATH, 'utf8'),
        msgCampanha: fs.readFileSync(MENSAGEM_CAMPANHA_PATH, 'utf8'),
        botConectado: conectado,
        statusTexto: statusTexto,
        campanhaRodando: campanhaEmAndamento,
        qrCode: qrCodeAtual,
        respostaAutomaticaPausada
    });
});

app.post('/api/mensagem/salvar', (req, res) => {
    const { tipo, texto } = req.body;
    const arquivo = tipo === 'bot' ? MENSAGEM_PATH : MENSAGEM_CAMPANHA_PATH;
    fs.writeFileSync(arquivo, texto, 'utf8');
    res.json({ mensagem: 'Mensagem atualizada com sucesso!' });
});

app.post('/api/bot/iniciar', (req, res) => {
    if (clientInstance) {
        return res.json({ mensagem: 'O WhatsApp já está conectado ou inicializando!' });
    }

    statusTexto = 'Iniciando / Aguardando QR Code...';
    qrCodeAtual = null;

    wppconnect.create({
        session: SESSION_NAME,
        folderNameToken: TOKENS_DIR,
        headless: true,
        useChrome: true,
        autoClose: 0,
        waitForLogin: true,
        logQR: false,
        catchQR: (base64Qr) => {
            qrCodeAtual = base64Qr;
            statusTexto = 'Aguardando leitura do QR Code...';
        },
        statusFind: (status) => {
            switch (status) {
                case 'qrReadSuccess':
                    qrCodeAtual = null;
                    statusTexto = 'QR Code lido! Sincronizando...';
                    break;
                case 'inChat':
                case 'isLogged':
                    qrCodeAtual = null;
                    statusTexto = 'Quase lá...';
                    break;
                case 'notLogged':
                    statusTexto = 'Aguardando leitura do QR Code...';
                    break;
                case 'qrReadError':
                case 'qrReadFail':
                    qrCodeAtual = null;
                    statusTexto = 'Erro ao ler o QR Code, tente novamente';
                    break;
                case 'phoneNotConnected':
                    statusTexto = 'Celular não conectado à internet';
                    break;
                case 'desconnectedMobile':
                    statusTexto = 'WhatsApp foi desconectado no celular';
                    break;
            }
        },
        onLoadingScreen: (percent, message) => {
            statusTexto = `Sincronizando... ${percent}%`;
        },
        browserArgs: [
            '--no-sandbox',
            '--disable-setuid-sandbox',
            '--disable-dev-shm-usage',
            '--disable-gpu',
            '--disable-backgrounding-occluded-windows',
            '--disable-renderer-backgrounding',
            '--disable-background-timer-throttling'
        ]
    })
    .then(client => {
        clientInstance = client;
        statusTexto = 'Conectado e Pronto!';
        qrCodeAtual = null;
        ativarRespostasAutomaticas(client);
        registrarEvento('conexao');
        console.log("🤖 WhatsApp conectado com sucesso!");
    })
    .catch(err => {
        statusTexto = 'Erro ao conectar';
        clientInstance = null;
        qrCodeAtual = null;
        console.log(err);
    });

    res.json({ mensagem: 'Iniciando o WhatsApp... Verifique o navegador/terminal.' });
});

// Encerra a conexão do WhatsApp
app.post('/api/bot/encerrar', async (req, res) => {
    if (!clientInstance) {
        return res.json({ mensagem: 'O WhatsApp já está desconectado!' });
    }

    try {
        await clientInstance.close();
    } catch (e) {
        console.log('Erro ao encerrar:', e);
    }

    clientInstance = null;
    statusTexto = 'Desconectado';
    qrCodeAtual = null;
    registrarEvento('desconexao');
    res.json({ mensagem: 'WhatsApp desconectado!' });
});

// Substitui a lista de clientes usada na campanha
app.post('/api/clientes/importar', (req, res) => {
    const { conteudo } = req.body;

    if (!conteudo || !conteudo.trim()) {
        return res.status(400).json({ mensagem: 'Arquivo vazio ou inválido!' });
    }

    fs.writeFileSync(CLIENTES_PATH, conteudo, 'utf8');
    res.json({ mensagem: 'Lista de contatos atualizada com sucesso!' });
});

// Dispara a campanha SOMENTE quando acionado pelo painel
app.post('/api/campanha/iniciar', async (req, res) => {
    if (!clientInstance) {
        return res.status(400).json({ mensagem: 'Primeiro conecte o WhatsApp!' });
    }
    if (campanhaEmAndamento) {
        return res.status(400).json({ mensagem: 'A campanha já está sendo executada!' });
    }

    campanhaEmAndamento = true;
    res.json({ mensagem: 'Campanha iniciada! Acompanhe o progresso pelo terminal.' });

    // Executa a campanha em segundo plano
    await dispararCampanha(clientInstance);
    campanhaEmAndamento = false;
});

// Progresso da campanha em andamento (ou da última executada)
app.get('/api/campanha/progresso', (req, res) => {
    res.json(getProgresso());
});

app.get('/api/dashboard', (req, res) => {
    res.json(obterResumo());
});

// --- ROTAS DE PROSPECÇÃO ---

app.post('/api/prospeccao/buscar', async (req, res) => {
    try {
        const resultado = await buscarNegocios(req.body || {});
        res.json(resultado);
    } catch (e) {
        const corpo = { erro: e.message || 'Erro ao buscar negócios.' };
        if (e.categoriasDisponiveis) corpo.categoriasDisponiveis = e.categoriasDisponiveis;
        res.status(400).json(corpo);
    }
});

app.post('/api/prospeccao/importar', (req, res) => {
    const { negocios, destino } = req.body || {};

    if (!Array.isArray(negocios) || negocios.length === 0) {
        return res.status(400).json({ mensagem: 'Nenhum negócio selecionado.' });
    }

    let adicionadosCsv = 0;
    let adicionadosCrm = 0;

    if (destino === 'csv' || destino === 'ambos') {
        const existentes = new Set();
        if (fs.existsSync(CLIENTES_PATH)) {
            fs.readFileSync(CLIENTES_PATH, 'utf8')
                .split('\n')
                .slice(1)
                .forEach(linha => {
                    const num = linha.replace(/\D/g, '');
                    if (num) existentes.add(num);
                });
        }

        const novosNumeros = [];
        negocios.forEach(n => {
            (n.telefone || '').split(/[;,/|]+/).forEach(parte => {
                const num = parte.replace(/\D/g, '');
                if (num && !existentes.has(num)) {
                    existentes.add(num);
                    novosNumeros.push(num);
                }
            });
        });

        if (novosNumeros.length > 0) {
            const arquivoExiste = fs.existsSync(CLIENTES_PATH);
            const conteudoAtual = arquivoExiste ? fs.readFileSync(CLIENTES_PATH, 'utf8') : '';
            const precisaQuebraLinha = conteudoAtual.length > 0 && !conteudoAtual.endsWith('\n');

            let paraEscrever = '';
            if (!arquivoExiste) paraEscrever += 'Telefone\n';
            if (precisaQuebraLinha) paraEscrever += '\n';
            paraEscrever += novosNumeros.join('\n') + '\n';

            fs.appendFileSync(CLIENTES_PATH, paraEscrever);
            adicionadosCsv = novosNumeros.length;
        }
    }

    if (destino === 'crm' || destino === 'ambos') {
        adicionadosCrm = crm.importarLeads(negocios);
    }

    res.json({
        mensagem: `${adicionadosCsv ? `${adicionadosCsv} contato(s) adicionados à lista de campanha. ` : ''}${adicionadosCrm ? `${adicionadosCrm} lead(s) criados no CRM.` : ''}`.trim() || 'Nenhum contato novo para importar.',
        adicionadosCsv,
        adicionadosCrm
    });
});

// --- ROTAS DO CRM ---

app.get('/api/crm/config', (req, res) => {
    res.json({ etapas: crm.ETAPAS, origens: crm.ORIGENS });
});

app.get('/api/crm/estatisticas', (req, res) => {
    res.json(crm.obterEstatisticasCrm());
});

app.get('/api/crm/clientes', (req, res) => {
    const { busca, etapa } = req.query;
    res.json(crm.listarClientes({ busca, etapa }));
});

app.post('/api/crm/clientes', (req, res) => {
    try {
        const cliente = crm.criarCliente(req.body || {});
        res.status(201).json(cliente);
    } catch (e) {
        res.status(400).json({ mensagem: e.message });
    }
});

app.put('/api/crm/clientes/:id', (req, res) => {
    try {
        const cliente = crm.atualizarCliente(req.params.id, req.body || {});
        res.json(cliente);
    } catch (e) {
        res.status(400).json({ mensagem: e.message });
    }
});

app.delete('/api/crm/clientes/:id', (req, res) => {
    try {
        crm.excluirCliente(req.params.id);
        res.json({ mensagem: 'Cliente excluído.' });
    } catch (e) {
        res.status(400).json({ mensagem: e.message });
    }
});

app.post('/api/crm/clientes/:id/etapa', (req, res) => {
    try {
        const cliente = crm.moverEtapa(req.params.id, (req.body || {}).etapa);
        res.json(cliente);
    } catch (e) {
        res.status(400).json({ mensagem: e.message });
    }
});

// Trava de segurança: pausa a resposta automática se enviar demais em pouco tempo
const LIMITE_ENVIOS = 5;
const JANELA_LIMITE_MS = 60 * 1000;
let enviosRecentes = [];
let respostaAutomaticaPausada = false;

function podeEnviarAutomatico() {
    if (respostaAutomaticaPausada) return false;

    const agora = Date.now();
    enviosRecentes = enviosRecentes.filter(t => agora - t < JANELA_LIMITE_MS);

    if (enviosRecentes.length >= LIMITE_ENVIOS) {
        respostaAutomaticaPausada = true;
        registrarEvento('pausa_seguranca');
        console.log(`🚨 Resposta automática PAUSADA: ${LIMITE_ENVIOS}+ mensagens em menos de 1 minuto (comportamento anômalo). Reinicie o bot depois de investigar.`);
        return false;
    }

    enviosRecentes.push(agora);
    return true;
}

function ativarRespostasAutomaticas(client) {
    const inicioEscuta = Math.floor(Date.now() / 1000);

    client.onMessage(async (message) => {
        if (!message.from || message.fromMe) return;
        if (!TIPOS_MENSAGEM_VALIDOS.has(message.type)) return;

        // Ignora grupos
        if (message.isGroupMsg) return;
        if (message.from.endsWith('@g.us')) return;
        if (message.author && message.author !== message.from) return;

        // Ignora status/broadcast
        if (message.broadcast) return;
        if (message.from === 'status@broadcast') return;

        // Ignora histórico sincronizado na conexão
        if (message.isNewMsg === false) return;
        const carimboTempo = typeof message.timestamp === 'number' ? message.timestamp : message.t;
        if (typeof carimboTempo === 'number' && carimboTempo < inicioEscuta) return;

        // Contatos podem chegar como @c.us (número) ou @lid (id vinculado)
        if (!message.from.endsWith("@c.us") && !message.from.endsWith("@lid")) return;

        const contato = message.from;
        const agora = Date.now();

        if (respondidos[contato] && agora - respondidos[contato] < COOLDOWN) return;

        if (!podeEnviarAutomatico()) return;

        try {
            const msgBot = fs.readFileSync(MENSAGEM_PATH, 'utf8');
            await client.sendText(contato, msgBot);
            respondidos[contato] = agora;
            registrarEvento('resposta_automatica', { contato });
            console.log("📩 Resposta automática enviada para:", contato);
        } catch (e) {
            console.log("Erro no envio:", e);
        }
    });
}

app.listen(3000, () => {
    console.log("==========================================");
    console.log("🌐 Painel rodando em: http://localhost:3000");
    console.log("==========================================");
    exec('start http://localhost:3000');
});