const fs = require('fs');
const path = require('path');

const DATA_DIR = path.resolve(__dirname, '..', 'data');
const CRM_PATH = path.join(DATA_DIR, 'crm.json');

// Funil genérico (serve qualquer negócio, não só concessionária/barbearia)
const ETAPAS = [
    { chave: 'primeiro_contato', rotulo: 'Primeiro Contato', emoji: '👋' },
    { chave: 'em_conversa', rotulo: 'Em Conversa', emoji: '🔍' },
    { chave: 'negociacao', rotulo: 'Negociação', emoji: '🤝' },
    { chave: 'fechado', rotulo: 'Fechado', emoji: '✅' },
    { chave: 'perdido', rotulo: 'Perdido', emoji: '❌' }
];

const ETAPAS_CHAVES = new Set(ETAPAS.map(e => e.chave));

const ORIGENS = [
    'WhatsApp', 'Instagram', 'Facebook', 'Presencial', 'Indicação',
    'Site', 'Prospecção', 'Outro'
];

function lerBanco() {
    if (!fs.existsSync(CRM_PATH)) {
        return { clientes: [], atividades: [] };
    }
    try {
        const conteudo = fs.readFileSync(CRM_PATH, 'utf8');
        const dados = JSON.parse(conteudo);
        return {
            clientes: Array.isArray(dados.clientes) ? dados.clientes : [],
            atividades: Array.isArray(dados.atividades) ? dados.atividades : []
        };
    } catch (e) {
        console.log('Erro ao ler crm.json, iniciando banco vazio:', e);
        return { clientes: [], atividades: [] };
    }
}

function salvarBanco(banco) {
    if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.writeFileSync(CRM_PATH, JSON.stringify(banco, null, 2));
}

function gerarId() {
    return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

// Remove acentos pra busca funcionar independente de como a pessoa digitar
const REGEX_DIACRITICOS = /[̀-ͯ]/g;

function normalizar(texto) {
    return texto.normalize('NFD').replace(REGEX_DIACRITICOS, '').toLowerCase();
}

function registrarAtividade(banco, clienteId, acao) {
    banco.atividades.unshift({
        id: gerarId(),
        clienteId,
        acao,
        criadoEm: new Date().toISOString()
    });
    banco.atividades = banco.atividades.slice(0, 200);
}

function listarClientes({ busca, etapa } = {}) {
    const banco = lerBanco();
    let clientes = banco.clientes;

    if (etapa) {
        clientes = clientes.filter(c => c.etapa === etapa);
    }
    if (busca && busca.trim()) {
        const termo = normalizar(busca.trim());
        clientes = clientes.filter(c =>
            normalizar(c.nome).includes(termo) ||
            (c.telefone || '').includes(termo)
        );
    }

    return clientes.slice().sort((a, b) => b.atualizadoEm.localeCompare(a.atualizadoEm));
}

function obterCliente(id) {
    const banco = lerBanco();
    return banco.clientes.find(c => c.id === id) || null;
}

function criarCliente(dados) {
    if (!dados || typeof dados.nome !== 'string' || !dados.nome.trim()) {
        throw new Error('Nome é obrigatório.');
    }

    const banco = lerBanco();
    const agora = new Date().toISOString();

    const cliente = {
        id: gerarId(),
        nome: dados.nome.trim(),
        telefone: (dados.telefone || '').trim() || null,
        email: (dados.email || '').trim() || null,
        origem: ORIGENS.includes(dados.origem) ? dados.origem : 'Outro',
        interesse: (dados.interesse || '').trim() || null,
        valorEstimado: Number(dados.valorEstimado) || 0,
        notas: (dados.notas || '').trim() || null,
        etapa: ETAPAS_CHAVES.has(dados.etapa) ? dados.etapa : 'primeiro_contato',
        criadoEm: agora,
        atualizadoEm: agora
    };

    banco.clientes.push(cliente);
    registrarAtividade(banco, cliente.id, `Lead criado: ${cliente.nome}`);
    salvarBanco(banco);
    return cliente;
}

function atualizarCliente(id, dados) {
    const banco = lerBanco();
    const cliente = banco.clientes.find(c => c.id === id);
    if (!cliente) throw new Error('Cliente não encontrado.');

    if (dados.nome !== undefined) cliente.nome = String(dados.nome).trim() || cliente.nome;
    if (dados.telefone !== undefined) cliente.telefone = String(dados.telefone).trim() || null;
    if (dados.email !== undefined) cliente.email = String(dados.email).trim() || null;
    if (dados.origem !== undefined && ORIGENS.includes(dados.origem)) cliente.origem = dados.origem;
    if (dados.interesse !== undefined) cliente.interesse = String(dados.interesse).trim() || null;
    if (dados.valorEstimado !== undefined) cliente.valorEstimado = Number(dados.valorEstimado) || 0;
    if (dados.notas !== undefined) cliente.notas = String(dados.notas).trim() || null;

    cliente.atualizadoEm = new Date().toISOString();
    registrarAtividade(banco, cliente.id, `Dados atualizados: ${cliente.nome}`);
    salvarBanco(banco);
    return cliente;
}

function excluirCliente(id) {
    const banco = lerBanco();
    const existe = banco.clientes.some(c => c.id === id);
    if (!existe) throw new Error('Cliente não encontrado.');

    banco.clientes = banco.clientes.filter(c => c.id !== id);
    banco.atividades = banco.atividades.filter(a => a.clienteId !== id);
    salvarBanco(banco);
}

function moverEtapa(id, etapa) {
    if (!ETAPAS_CHAVES.has(etapa)) throw new Error('Etapa inválida.');

    const banco = lerBanco();
    const cliente = banco.clientes.find(c => c.id === id);
    if (!cliente) throw new Error('Cliente não encontrado.');

    const etapaAnterior = cliente.etapa;
    cliente.etapa = etapa;
    cliente.atualizadoEm = new Date().toISOString();

    const infoEtapa = ETAPAS.find(e => e.chave === etapa);
    if (etapaAnterior !== etapa) {
        registrarAtividade(banco, cliente.id, `${cliente.nome} movido para "${infoEtapa?.rotulo || etapa}"`);
    }

    salvarBanco(banco);
    return cliente;
}

// Cria (ou ignora se já existir pelo telefone) um lead vindo da prospecção
function importarLeads(negocios) {
    const banco = lerBanco();
    const agora = new Date().toISOString();
    const telefonesExistentes = new Set(
        banco.clientes.map(c => (c.telefone || '').replace(/\D/g, '')).filter(Boolean)
    );

    let importados = 0;

    for (const negocio of negocios) {
        const telefoneLimpo = (negocio.telefone || '').replace(/\D/g, '');
        if (telefoneLimpo && telefonesExistentes.has(telefoneLimpo)) continue;

        const cliente = {
            id: gerarId(),
            nome: negocio.nome || 'Sem nome',
            telefone: negocio.telefone || null,
            email: null,
            origem: 'Prospecção',
            interesse: negocio.endereco || null,
            valorEstimado: 0,
            notas: negocio.site ? `Site: ${negocio.site}` : null,
            etapa: 'primeiro_contato',
            criadoEm: agora,
            atualizadoEm: agora
        };

        banco.clientes.push(cliente);
        if (telefoneLimpo) telefonesExistentes.add(telefoneLimpo);
        registrarAtividade(banco, cliente.id, `Lead importado da prospecção: ${cliente.nome}`);
        importados++;
    }

    salvarBanco(banco);
    return importados;
}

function obterEstatisticasCrm() {
    const banco = lerBanco();
    const clientes = banco.clientes;

    const clientesPorEtapa = {};
    ETAPAS.forEach(e => clientesPorEtapa[e.chave] = 0);
    clientes.forEach(c => {
        if (clientesPorEtapa[c.etapa] !== undefined) clientesPorEtapa[c.etapa]++;
    });

    const emNegociacao = clientes.filter(c => c.etapa !== 'fechado' && c.etapa !== 'perdido');
    const totalNegociacao = emNegociacao.reduce((soma, c) => soma + (c.valorEstimado || 0), 0);

    const fechados = clientesPorEtapa.fechado || 0;
    const perdidos = clientesPorEtapa.perdido || 0;
    const finalizados = fechados + perdidos;
    const taxaConversao = finalizados > 0 ? (fechados / finalizados) * 100 : 0;

    return {
        totalNegociacao,
        clientesAtivos: emNegociacao.length,
        taxaConversao,
        clientesPorEtapa,
        atividadesRecentes: banco.atividades.slice(0, 10)
    };
}

module.exports = {
    ETAPAS,
    ORIGENS,
    listarClientes,
    obterCliente,
    criarCliente,
    atualizarCliente,
    excluirCliente,
    moverEtapa,
    importarLeads,
    obterEstatisticasCrm
};
