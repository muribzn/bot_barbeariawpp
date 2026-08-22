// Mapeia termos em português pra tags do OpenStreetMap
const MAPA_CATEGORIAS = {
    barbearia: 'shop=hairdresser',
    salao: 'shop=beauty',
    'salão de beleza': 'shop=beauty',
    restaurante: 'amenity=restaurant',
    padaria: 'shop=bakery',
    farmacia: 'amenity=pharmacy',
    mercado: 'shop=supermarket',
    academia: 'leisure=fitness_centre',
    pet: 'shop=pet',
    petshop: 'shop=pet',
    oficina: 'shop=car_repair',
    lanchonete: 'amenity=fast_food',
};

const USER_AGENT = 'PainelWhatsAppBot/1.0 (uso comercial local)';

// Converte o nome da região (ex: "Sorocaba, SP") em coordenadas
async function geocodificarRegiao(regiao) {
    const url = `https://nominatim.openstreetmap.org/search?format=json&q=${encodeURIComponent(regiao + ', Brasil')}&limit=1`;

    const resp = await fetch(url, {
        headers: { 'User-Agent': USER_AGENT }
    });

    if (!resp.ok) throw new Error('Falha ao geocodificar a região');

    const data = await resp.json();
    if (!data || data.length === 0) {
        throw new Error('Região não encontrada');
    }

    return {
        lat: parseFloat(data[0].lat),
        lon: parseFloat(data[0].lon)
    };
}

// Busca os negócios ao redor do ponto usando Overpass API
async function buscarNegociosOverpass(lat, lon, tagOsm, raioMetros) {
    const [chave, valor] = tagOsm.split('=');

    const query = `
        [out:json][timeout:25];
        (
          node["${chave}"="${valor}"](around:${raioMetros},${lat},${lon});
          way["${chave}"="${valor}"](around:${raioMetros},${lat},${lon});
        );
        out center tags;
    `;

    const resp = await fetch('https://overpass-api.de/api/interpreter', {
        method: 'POST',
        headers: {
            'Content-Type': 'text/plain',
            'User-Agent': USER_AGENT,
            Accept: 'application/json'
        },
        body: query
    });

    if (!resp.ok) throw new Error('Falha ao consultar a Overpass API');

    const data = await resp.json();
    return data.elements || [];
}

function formatarNegocio(el) {
    const tags = el.tags || {};
    const nome = tags.name;
    if (!nome) return null;

    const lat = el.lat ?? el.center?.lat ?? 0;
    const lon = el.lon ?? el.center?.lon ?? 0;

    const partesEndereco = [
        tags['addr:street'],
        tags['addr:housenumber'],
        tags['addr:suburb'],
        tags['addr:city']
    ].filter(Boolean);

    return {
        nome,
        telefone: tags.phone || tags['contact:phone'] || null,
        site: tags.website || tags['contact:website'] || null,
        endereco: partesEndereco.length > 0 ? partesEndereco.join(', ') : null,
        horario: tags.opening_hours || null,
        latitude: lat,
        longitude: lon
    };
}

async function buscarNegocios({ regiao, categoria, raioKm }) {
    if (typeof regiao !== 'string' || !regiao.trim() || regiao.length > 100) {
        throw new Error('Informe uma região válida.');
    }
    if (typeof categoria !== 'string' || !categoria.trim() || categoria.length > 50) {
        throw new Error('Informe uma categoria válida.');
    }
    if (raioKm !== undefined && (typeof raioKm !== 'number' || !Number.isFinite(raioKm) || raioKm <= 0 || raioKm > 50)) {
        throw new Error('O raio deve ser um número entre 0 e 50 km.');
    }

    const categoriaChave = categoria.toLowerCase().trim();
    const tagOsm = MAPA_CATEGORIAS[categoriaChave];

    if (!tagOsm) {
        const erro = new Error(`Categoria "${categoria}" não mapeada.`);
        erro.categoriasDisponiveis = Object.keys(MAPA_CATEGORIAS);
        throw erro;
    }

    const { lat, lon } = await geocodificarRegiao(regiao);
    const raio = (raioKm || 5) * 1000;
    const elementosBrutos = await buscarNegociosOverpass(lat, lon, tagOsm, raio);

    const negocios = elementosBrutos
        .map(formatarNegocio)
        .filter(Boolean);

    return {
        regiaoBuscada: regiao,
        coordenadas: { lat, lon },
        totalEncontrado: negocios.length,
        negocios
    };
}

module.exports = { buscarNegocios, MAPA_CATEGORIAS };
