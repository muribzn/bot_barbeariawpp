let ultimoResultado = null;

function escaparCsv(valor) {
    const texto = valor === null || valor === undefined ? '' : String(valor);
    return `"${texto.replace(/"/g, '""')}"`;
}

function baixarCsv(nomeArquivo, linhas) {
    const csv = '﻿' + linhas.map(linha => linha.map(escaparCsv).join(',')).join('\r\n');
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = nomeArquivo;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
}

document.getElementById('formBusca').addEventListener('submit', async (e) => {
    e.preventDefault();

    const regiao = document.getElementById('campoRegiao').value.trim();
    const categoria = document.getElementById('campoCategoria').value;
    const btnBuscar = document.getElementById('btnBuscar');

    btnBuscar.disabled = true;
    btnBuscar.textContent = 'Buscando...';

    try {
        const res = await fetch('/api/prospeccao/buscar', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ regiao, categoria })
        });
        const data = await res.json();

        if (!res.ok) {
            let msg = data.erro || 'Erro ao buscar negócios.';
            if (data.categoriasDisponiveis) {
                msg += ` Categorias disponíveis: ${data.categoriasDisponiveis.join(', ')}`;
            }
            toast(msg, 'error');
            return;
        }

        ultimoResultado = data;
        renderizarResultados(data);
    } catch (e) {
        toast('Falha na requisição. Verifique sua conexão e tente novamente.', 'error');
    } finally {
        btnBuscar.disabled = false;
        btnBuscar.textContent = 'Buscar';
    }
});

function renderizarResultados(data) {
    const card = document.getElementById('cardResultados');
    const desc = document.getElementById('descResultados');
    const lista = document.getElementById('listaResultados');

    card.hidden = false;
    desc.textContent = `${data.totalEncontrado} resultado(s) encontrado(s) em ${data.regiaoBuscada}`;
    lista.innerHTML = '';

    document.getElementById('selecionarTodos').checked = false;

    if (data.negocios.length === 0) {
        lista.innerHTML = '<p class="empty-panel">Nenhum negócio encontrado nessa região com dados cadastrados.</p>';
        return;
    }

    data.negocios.forEach((n, i) => {
        const item = document.createElement('label');
        item.className = 'resultado-card';

        const partes = [];
        if (n.endereco) partes.push(`📍 ${n.endereco}`);
        if (n.telefone) partes.push(`📞 ${n.telefone}`);
        if (n.horario) partes.push(`🕒 ${n.horario}`);
        if (n.site) partes.push(`🌐 ${n.site}`);
        if (!n.telefone && !n.site) partes.push('<span class="empty-hint">Sem dados de contato disponíveis</span>');

        item.innerHTML = `
            <input type="checkbox" class="resultado-check" data-indice="${i}">
            <div>
                <h3 class="resultado-title">${escaparHtml(n.nome)}</h3>
                <div class="resultado-meta">${partes.map(p => `<p>${p}</p>`).join('')}</div>
            </div>
        `;
        lista.appendChild(item);
    });
}

function escaparHtml(texto) {
    const div = document.createElement('div');
    div.textContent = texto;
    return div.innerHTML;
}

document.getElementById('selecionarTodos').addEventListener('change', (e) => {
    document.querySelectorAll('.resultado-check').forEach(chk => chk.checked = e.target.checked);
});

function obterSelecionados() {
    if (!ultimoResultado) return [];
    const indices = Array.from(document.querySelectorAll('.resultado-check:checked'))
        .map(chk => Number(chk.dataset.indice));
    return indices.map(i => ultimoResultado.negocios[i]);
}

async function importar(destino) {
    const selecionados = obterSelecionados();
    if (selecionados.length === 0) {
        toast('Selecione ao menos um negócio.', 'error');
        return;
    }

    try {
        const res = await fetch('/api/prospeccao/importar', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ negocios: selecionados, destino })
        });
        const data = await res.json();
        toast(data.mensagem, res.ok ? 'success' : 'error');
    } catch (e) {
        toast('Erro de conexão ao importar.', 'error');
    }
}

document.getElementById('btnImportarCsv').addEventListener('click', () => importar('csv'));
document.getElementById('btnImportarCrm').addEventListener('click', () => importar('crm'));

document.getElementById('btnExportarCsv').addEventListener('click', () => {
    const selecionados = obterSelecionados();
    if (selecionados.length === 0) {
        toast('Selecione ao menos um negócio.', 'error');
        return;
    }

    baixarCsv('prospeccao.csv', [
        ['nome', 'telefone', 'site', 'endereco', 'horario'],
        ...selecionados.map(n => [n.nome, n.telefone, n.site, n.endereco, n.horario])
    ]);
});
