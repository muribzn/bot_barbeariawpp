let etapas = [];
let origens = [];
let clientesAtuais = [];
let etapaArrastando = null;

function formatarMoeda(valor) {
    return (valor || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

function escaparHtml(texto) {
    const div = document.createElement('div');
    div.textContent = texto ?? '';
    return div.innerHTML;
}

function rotuloEtapa(chave) {
    const info = etapas.find(e => e.chave === chave);
    return info ? `${info.emoji} ${info.rotulo}` : chave;
}

async function carregarConfig() {
    const res = await fetch('/api/crm/config');
    const data = await res.json();
    etapas = data.etapas;
    origens = data.origens;

    const filtroEtapa = document.getElementById('crmFiltroEtapa');
    const campoEtapa = document.getElementById('campoEtapa');
    const campoOrigem = document.getElementById('campoOrigem');

    etapas.forEach(e => {
        filtroEtapa.insertAdjacentHTML('beforeend', `<option value="${e.chave}">${e.emoji} ${e.rotulo}</option>`);
        campoEtapa.insertAdjacentHTML('beforeend', `<option value="${e.chave}">${e.emoji} ${e.rotulo}</option>`);
    });

    origens.forEach(o => {
        campoOrigem.insertAdjacentHTML('beforeend', `<option value="${o}">${o}</option>`);
    });
}

async function carregarEstatisticas() {
    try {
        const res = await fetch('/api/crm/estatisticas');
        const data = await res.json();

        document.getElementById('crmTotalNegociacao').textContent = formatarMoeda(data.totalNegociacao);
        document.getElementById('crmClientesAtivos').textContent = data.clientesAtivos;
        document.getElementById('crmTaxaConversao').textContent = `${data.taxaConversao.toFixed(1)}%`;
    } catch (e) {
        console.error(e);
    }
}

async function carregarClientes() {
    try {
        const busca = document.getElementById('crmBusca').value;
        const etapa = document.getElementById('crmFiltroEtapa').value;

        const params = new URLSearchParams();
        if (busca) params.set('busca', busca);
        if (etapa) params.set('etapa', etapa);

        const res = await fetch(`/api/crm/clientes?${params.toString()}`);
        clientesAtuais = await res.json();

        renderizarTabela();
        renderizarFunil();
    } catch (e) {
        console.error(e);
    }
}

function renderizarTabela() {
    const corpo = document.getElementById('crmTabelaCorpo');
    const vazio = document.getElementById('crmTabelaVazia');

    corpo.innerHTML = '';
    vazio.hidden = clientesAtuais.length > 0;

    clientesAtuais.forEach(c => {
        const tr = document.createElement('tr');
        tr.className = 'clicavel';
        tr.innerHTML = `
            <td>${escaparHtml(c.nome)}</td>
            <td>${escaparHtml(c.telefone) || '—'}</td>
            <td><span class="badge-etapa">${rotuloEtapa(c.etapa)}</span></td>
            <td>${formatarMoeda(c.valorEstimado)}</td>
            <td>${escaparHtml(c.origem)}</td>
            <td class="col-acoes">
                <button type="button" class="btn-icon btn-icon-tabela" data-excluir="${c.id}" title="Excluir">✕</button>
            </td>
        `;
        tr.addEventListener('click', (e) => {
            if (e.target.closest('[data-excluir]')) return;
            abrirModal(c);
        });
        corpo.appendChild(tr);
    });

    corpo.querySelectorAll('[data-excluir]').forEach(btn => {
        btn.addEventListener('click', async (e) => {
            e.stopPropagation();
            await excluirCliente(btn.dataset.excluir);
        });
    });
}

function renderizarFunil() {
    const board = document.getElementById('viewFunil');
    board.innerHTML = '';

    etapas.forEach(etapaInfo => {
        const clientesDaEtapa = clientesAtuais.filter(c => c.etapa === etapaInfo.chave);

        const coluna = document.createElement('div');
        coluna.className = 'kanban-column';
        coluna.dataset.etapa = etapaInfo.chave;

        coluna.innerHTML = `
            <div class="kanban-column-header">
                <span>${etapaInfo.emoji} ${etapaInfo.rotulo}</span>
                <span class="kanban-column-count">${clientesDaEtapa.length}</span>
            </div>
        `;

        clientesDaEtapa.forEach(c => {
            const card = document.createElement('div');
            card.className = 'kanban-card';
            card.draggable = true;
            card.dataset.id = c.id;
            card.innerHTML = `
                <div class="kanban-card-nome">${escaparHtml(c.nome)}</div>
                <div class="kanban-card-info">${escaparHtml(c.telefone) || 'sem telefone'} · ${formatarMoeda(c.valorEstimado)}</div>
            `;

            card.addEventListener('click', () => abrirModal(c));

            card.addEventListener('dragstart', () => {
                etapaArrastando = c.id;
                card.classList.add('arrastando');
            });
            card.addEventListener('dragend', () => card.classList.remove('arrastando'));

            coluna.appendChild(card);
        });

        coluna.addEventListener('dragover', (e) => {
            e.preventDefault();
            coluna.classList.add('arrastando-sobre');
        });
        coluna.addEventListener('dragleave', () => coluna.classList.remove('arrastando-sobre'));
        coluna.addEventListener('drop', async (e) => {
            e.preventDefault();
            coluna.classList.remove('arrastando-sobre');
            if (etapaArrastando) {
                await moverEtapaCliente(etapaArrastando, etapaInfo.chave);
                etapaArrastando = null;
            }
        });

        board.appendChild(coluna);
    });
}

async function moverEtapaCliente(id, etapa) {
    try {
        const res = await fetch(`/api/crm/clientes/${id}/etapa`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ etapa })
        });
        if (!res.ok) {
            const data = await res.json();
            toast(data.mensagem || 'Erro ao mover cliente.', 'error');
            return;
        }
        await carregarClientes();
        await carregarEstatisticas();
    } catch (e) {
        toast('Erro de conexão ao mover cliente.', 'error');
    }
}

async function excluirCliente(id) {
    if (!confirm('Excluir este cliente? Essa ação não pode ser desfeita.')) return;

    try {
        const res = await fetch(`/api/crm/clientes/${id}`, { method: 'DELETE' });
        const data = await res.json();
        toast(data.mensagem, res.ok ? 'success' : 'error');
        if (res.ok) {
            fecharModal();
            await carregarClientes();
            await carregarEstatisticas();
        }
    } catch (e) {
        toast('Erro de conexão ao excluir cliente.', 'error');
    }
}

function abrirModal(cliente) {
    document.getElementById('modalTitulo').textContent = cliente ? 'Editar Cliente' : 'Novo Cliente';
    document.getElementById('campoId').value = cliente?.id || '';
    document.getElementById('campoNome').value = cliente?.nome || '';
    document.getElementById('campoTelefone').value = cliente?.telefone || '';
    document.getElementById('campoEmail').value = cliente?.email || '';
    document.getElementById('campoOrigem').value = cliente?.origem || origens[0];
    document.getElementById('campoEtapa').value = cliente?.etapa || etapas[0].chave;
    document.getElementById('campoInteresse').value = cliente?.interesse || '';
    document.getElementById('campoValor').value = cliente?.valorEstimado || '';
    document.getElementById('campoNotas').value = cliente?.notas || '';
    document.getElementById('btnExcluirCliente').hidden = !cliente;

    document.getElementById('modalCliente').hidden = false;
}

function fecharModal() {
    document.getElementById('modalCliente').hidden = true;
    document.getElementById('formCliente').reset();
}

document.getElementById('btnNovoCliente').addEventListener('click', () => abrirModal(null));
document.getElementById('btnFecharModal').addEventListener('click', fecharModal);
document.getElementById('modalCliente').addEventListener('click', (e) => {
    if (e.target.id === 'modalCliente') fecharModal();
});

document.getElementById('btnExcluirCliente').addEventListener('click', () => {
    const id = document.getElementById('campoId').value;
    if (id) excluirCliente(id);
});

document.getElementById('formCliente').addEventListener('submit', async (e) => {
    e.preventDefault();

    const id = document.getElementById('campoId').value;
    const dados = {
        nome: document.getElementById('campoNome').value,
        telefone: document.getElementById('campoTelefone').value,
        email: document.getElementById('campoEmail').value,
        origem: document.getElementById('campoOrigem').value,
        etapa: document.getElementById('campoEtapa').value,
        interesse: document.getElementById('campoInteresse').value,
        valorEstimado: document.getElementById('campoValor').value,
        notas: document.getElementById('campoNotas').value
    };

    try {
        const res = await fetch(id ? `/api/crm/clientes/${id}` : '/api/crm/clientes', {
            method: id ? 'PUT' : 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(dados)
        });
        const data = await res.json();

        if (!res.ok) {
            toast(data.mensagem || 'Erro ao salvar cliente.', 'error');
            return;
        }

        toast(id ? 'Cliente atualizado!' : 'Cliente criado!', 'success');
        fecharModal();
        await carregarClientes();
        await carregarEstatisticas();
    } catch (e) {
        toast('Erro de conexão ao salvar cliente.', 'error');
    }
});

document.getElementById('crmBusca').addEventListener('input', debounce(carregarClientes, 300));
document.getElementById('crmFiltroEtapa').addEventListener('change', carregarClientes);

function debounce(fn, ms) {
    let timer = null;
    return (...args) => {
        clearTimeout(timer);
        timer = setTimeout(() => fn(...args), ms);
    };
}

document.getElementById('btnViewTabela').addEventListener('click', () => alternarView('tabela'));
document.getElementById('btnViewFunil').addEventListener('click', () => alternarView('funil'));

function alternarView(view) {
    document.getElementById('viewTabela').hidden = view !== 'tabela';
    document.getElementById('viewFunil').hidden = view !== 'funil';
    document.getElementById('btnViewTabela').classList.toggle('active', view === 'tabela');
    document.getElementById('btnViewFunil').classList.toggle('active', view === 'funil');
}

(async function iniciar() {
    await carregarConfig();
    await carregarClientes();
    await carregarEstatisticas();
})();
