/**
 * NEXUS FINANCE | IPHONE & BANK NOTIFICATION PARSER (notificationParser.js)
 * Interpreta notificações de bancos brasileiros (Nubank, C6, Itaú, Inter, Santander, Bradesco, BB),
 * textos extraídos por OCR (Atalhos do iOS) e gatilhos da Carteira (Apple Pay / Wallet).
 */

const CATEGORY_RULES = [
    {
        cat: 'Alimentação',
        re: /\b(ifood|ifd\*|rappi|ze delivery|zedelivery|uber\s*eats|restaurante|padaria|panificadora|confeitaria|lanchonete|lanche|burger|hamburgueria|mcdonald|mc donald|bk\b|burger king|outback|madero|coco bambu|pizza|pizzaria|sushi|temaki|acougue|hortifruti|sacolao|mercado|supermercado|hipermercado|atacadao|assai|carrefour|pao de acucar|extra\b|dia\b|guanabara|mundial|zonasul|cafe|cafeteria|starbucks|sorvete|acai|bar e rest|churrascaria|bistro|empada|pastel|doceria)\b/i
    },
    {
        cat: 'Transporte',
        re: /\b(uber|99app|99\s*pop|99\*|indriver|taxi|posto|shell|ipiranga|petrobras|br mania|ale\b|combustivel|gasolina|etanol|estacionamento|estapar|indigo|multipark|sem parar|semparar|veloe|conectcar|taggy|pedagio|metro|cptm|sptrans|bilhete unico|riocard|onibus|rodoviaria|latam|gol\b|azul\b|passagem|localiza|movida|unidas|turbi|oficina|pneu|autocenter|lavajato)\b/i
    },
    {
        cat: 'Saúde',
        re: /\b(farmacia|drogaria|drogasil|droga\s*raia|raia\b|pacheco|drogaria\s*sao\s*paulo|dpsp|pague\s*menos|araujo|panvel|nissei|ultrafarma|hospital|clinica|laboratorio|fleury|dasa|lavoisier|sabin|hermes\s*pardini|medico|consulta|dentista|odonto|psicolog|fisioterapia|unimed|amil|bradesco\s*saude|sulamerica|hapvida|academia|smart\s*fit|smartfit|bluefit|bodytech|totalpass|gympass|wellhub)\b/i
    },
    {
        cat: 'Moradia',
        re: /\b(aluguel|condominio|iptu|luz\b|energia|cemig|enel|cpfl|light|celesc|copel|coelba|celpe|equatorial|energisa|neoenergia|agua\b|saneamento|sabesp|copasa|sanepar|cedae|saneago|corsan|cagece|embasa|gas\b|comgas|naturgy|ultragaz|supergasbras|internet|fibra|vivo|claro|tim\b|oi\b|net\b|sky\b|leroy\s*merlin|telhanorte|c&c|ferragens|marceneiro|eletricista|encanador)\b/i
    },
    {
        cat: 'Lazer',
        re: /\b(netflix|spotify|amazon\s*prime|prime\s*video|disney|hbo|max\b|apple\.com\/bill|apple\s*music|icloud|youtube|google\s*play|globoplay|paramount|crunchyroll|cinema|cinemark|kinoplex|uci\b|ingresso|sympla|eventim|ticketmaster|steam|playstation|psn|xbox|nintendo|epic\s*games|riot|bar\b|pub\b|cervejaria|balada|show|teatro|hotel|airbnb|booking|decolar|hoteis)\b/i
    },
    {
        cat: 'Educação',
        re: /\b(escola|faculdade|universidade|colegio|curso|mensalidade|udemy|alura|coursera|rocketseat|domestika|duolingo|livraria|saraiva|leitura|cultura|kindle|papelaria|kalunga)\b/i
    }
];

const BANK_PATTERNS = [
    { name: 'Nubank', re: /\b(nubank|nu\s*pagamentos|roxinho)\b/i },
    { name: 'C6', re: /\b(c6\s*bank|c6\s*carbon|banco\s*c6|\bc6\b)\b/i },
    { name: 'Itaú', re: /\b(itau|itaú|personnalite|uniclass|iti)\b/i },
    { name: 'Inter', re: /\b(banco\s*inter|\binter\b)\b/i },
    { name: 'Santander', re: /\b(santander|sx\b|unique)\b/i },
    { name: 'Bradesco', re: /\b(bradesco|next\b)\b/i },
    { name: 'Banco do Brasil', re: /\b(banco\s*do\s*brasil|ourocard|\bbb\b)\b/i },
    { name: 'XP', re: /\b(xp\s*investimentos|cartao\s*xp|\bxp\b)\b/i },
    { name: 'BTG', re: /\b(btg\s*pactual|\bbtg\b)\b/i },
    { name: 'Mercado Pago', re: /\b(mercado\s*pago|mercadopago)\b/i },
    { name: 'PicPay', re: /\b(picpay)\b/i },
    { name: 'Caixa', re: /\b(caixa\s*economica|\bcaixa\b)\b/i }
];

export function brTodayISO() {
    try {
        const parts = new Intl.DateTimeFormat('en-CA', {
            timeZone: 'America/Sao_Paulo',
            year: 'numeric',
            month: '2-digit',
            day: '2-digit'
        }).formatToParts(new Date());
        const y = parts.find(p => p.type === 'year')?.value;
        const m = parts.find(p => p.type === 'month')?.value;
        const d = parts.find(p => p.type === 'day')?.value;
        if (y && m && d) return `${y}-${m}-${d}`;
    } catch (_) { /* fallback below */ }
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}

export function parseCurrencyNumber(raw) {
    if (typeof raw === 'number') return Number.isFinite(raw) ? Math.abs(raw) : 0;
    if (!raw) return 0;
    let s = String(raw).trim();
    // Extrai o primeiro número monetário se vier com texto ao redor (ex.: "R$ 1.234,56" ou "$45.90")
    const m = s.match(/(\d{1,3}(?:\.\d{3})+,\d{1,2}|\d{1,3}(?:,\d{3})+\.\d{1,2}|\d+[.,]\d{1,2}|\d+)/);
    if (!m) return 0;
    s = m[1];
    if (s.includes(',') && s.includes('.')) {
        if (s.lastIndexOf(',') > s.lastIndexOf('.')) {
            s = s.replace(/\./g, '').replace(',', '.');
        } else {
            s = s.replace(/,/g, '');
        }
    } else if (s.includes(',')) {
        s = s.replace(',', '.');
    }
    const n = parseFloat(s);
    return Number.isFinite(n) ? Math.abs(n) : 0;
}

export function inferCategory(description, entryType = 'despesa') {
    const text = String(description || '');
    if (entryType === 'receita') {
        if (/\b(salario|pagamento|adiantamento|holerite|pro-labore)\b/i.test(text)) return 'Salário';
        if (/\b(freela|servico|consultoria|projeto|honorario)\b/i.test(text)) return 'Serviços/Freelance';
        if (/\b(dividendo|rendimento|jcp|fii|cdb)\b/i.test(text)) return 'Dividendos/Rendimentos';
        if (/\b(aluguel)\b/i.test(text)) return 'Aluguel Recebido';
        return 'Reembolso/Outros';
    }
    for (const rule of CATEGORY_RULES) {
        if (rule.re.test(text)) return rule.cat;
    }
    return 'Outros';
}

export function detectBankHint(text) {
    const s = String(text || '');
    for (const b of BANK_PATTERNS) {
        if (b.re.test(s)) return b.name;
    }
    return null;
}

/**
 * Limpa ruídos comuns de OCR da barra de status do iPhone (horário, 5G, bateria, etc.)
 */
function cleanOcrText(rawText) {
    return String(rawText || '')
        .replace(/\r/g, '\n')
        .split('\n')
        .map(line => line.trim())
        .filter(line => {
            if (!line) return false;
            if (/^\d{1,2}:\d{2}(\s*(AM|PM))?$/i.test(line)) return false;
            if (/^(5G|4G|LTE|Wi-Fi|\d{1,3}%)$/i.test(line)) return false;
            if (/^(agora|há \d+ min|ontem|hoje|notificaç(ão|ões))$/i.test(line)) return false;
            return true;
        })
        .join(' ')
        .replace(/\s+/g, ' ')
        .trim();
}

/**
 * Recebe um payload flexível (JSON do Atalhos do iOS, Apple Pay ou texto bruto de notificação/OCR)
 * e devolve uma transação padronizada para o Nexus Finance.
 */
export function parseBankNotification(input = {}) {
    const payload = typeof input === 'string' ? { text: input } : (input || {});
    const rawText = cleanOcrText(
        payload.text || payload.texto || payload.mensagem || payload.message || payload.body || payload.raw || ''
    );
    const combinedContext = [
        rawText,
        payload.card || payload.cartao || payload.banco || payload.bank || payload.pass || '',
        payload.merchant || payload.estabelecimento || payload.descricao || payload.description || ''
    ].join(' ').trim();

    // 1. Identificar Tipo (Receita vs Despesa) e Canal (Cartão de Crédito vs Conta Corrente/Pix/Débito)
    let entryType = 'despesa';
    let paymentChannel = 'cartao'; // 'cartao' ou 'conta'

    const explicitType = String(payload.type || payload.tipo || '').toLowerCase().trim();
    if (explicitType === 'receita' || explicitType === 'entrada' || explicitType === 'income') {
        entryType = 'receita';
        paymentChannel = 'conta';
    } else if (explicitType === 'pix' || explicitType === 'debito' || explicitType === 'débito' || explicitType === 'conta') {
        entryType = 'despesa';
        paymentChannel = 'conta';
    } else if (explicitType === 'cartao' || explicitType === 'cartão' || explicitType === 'credito' || explicitType === 'crédito') {
        entryType = 'despesa';
        paymentChannel = 'cartao';
    } else if (rawText) {
        if (/\b(pix\s+recebido|recebeu\s+um\s+pix|transfer[êe]ncia\s+recebida|valor\s+recebido|dep[óo]sito\s+recebido|pagamento\s+recebido|voc[êe]\s+recebeu|estorno|reembolso)\b/i.test(rawText)) {
            entryType = 'receita';
            paymentChannel = 'conta';
        } else if (/\b(pix\s+enviado|transfer[êe]ncia\s+pix|enviou\s+um\s+pix|voc[êe]\s+enviou|no\s+d[ée]bito|compra\s+no\s+d[ée]bito|d[ée]bito\s+aprovad[ao]|boleto\s+pago|pagamento\s+de\s+boleto|pagamento\s+efetuado)\b/i.test(rawText)) {
            entryType = 'despesa';
            paymentChannel = 'conta';
        }
    }

    // 2. Identificar Valor e Parcelas
    let parcelas = parseInt(payload.installments || payload.parcelas, 10) || 1;
    let valorTotal = parseCurrencyNumber(payload.amount ?? payload.valor ?? payload.value);
    let valorParcela = valorTotal;

    if (rawText) {
        // Caso A: "3x de R$ 50,00"
        const mParcelaValor = rawText.match(/(\d{1,2})\s*x\s*de\s*R\$\s*(\d{1,3}(?:\.\d{3})*,\d{2}|\d+(?:[.,]\d{1,2})?)/i);
        // Caso B: "R$ 300,00 em 3x" ou "parcelado em 3x"
        const mEmParcelas = rawText.match(/(?:em|parcelado\s+em)\s+(\d{1,2})\s*x\b/i);

        if (mParcelaValor) {
            parcelas = Math.max(1, parseInt(mParcelaValor[1], 10));
            valorParcela = parseCurrencyNumber(mParcelaValor[2]);
            valorTotal = parseFloat((valorParcela * parcelas).toFixed(2));
        } else {
            if (!payload.installments && !payload.parcelas && mEmParcelas) {
                const p = parseInt(mEmParcelas[1], 10);
                if (p >= 1 && p <= 36) parcelas = p;
            }
            if (valorTotal <= 0) {
                // Normaliza fala da Siri como "48 e 90" -> "48,90"
                const normalizedSpeech = rawText.replace(/\b(\d{1,4})\s+e\s+(\d{2})\b/gi, '$1,$2');
                const mBrl = normalizedSpeech.match(/R\$\s*(\d{1,3}(?:\.\d{3})*,\d{1,2}|\d+(?:[.,]\d{1,2})?)/i)
                    || normalizedSpeech.match(/BRL\s*(\d{1,3}(?:\.\d{3})*,\d{1,2}|\d+(?:[.,]\d{1,2})?)/i)
                    || normalizedSpeech.match(/\b(\d{1,3}(?:\.\d{3})+,\d{1,2}|\d+,\d{1,2})\b/)
                    || normalizedSpeech.match(/\b(\d+(?:[.,]\d{1,2})?)\s*(?:reais|real)\b/i)
                    || normalizedSpeech.match(/(?:valor|por|de)\s+(\d+(?:[.,]\d{1,2})?)\b/i)
                    || normalizedSpeech.match(/\b(\d+(?:[.,]\d{1,2})?)\b/);
                if (mBrl) {
                    valorTotal = parseCurrencyNumber(mBrl[1]);
                }
            }
            valorParcela = parcelas > 1 ? parseFloat((valorTotal / parcelas).toFixed(2)) : valorTotal;
        }
    } else if (parcelas > 1 && valorTotal > 0) {
        valorParcela = parseFloat((valorTotal / parcelas).toFixed(2));
    }

    // 3. Identificar Estabelecimento / Descrição
    let descricao = String(
        payload.merchant || payload.estabelecimento || payload.descricao || payload.description || payload.name || ''
    ).trim();

    if (!descricao && rawText) {
        const patterns = [
            // "Compra de R$ 48,90 APROVADA em IFOOD *IFOOD para o cartão..."
            /(?:aprovad[ao]\s+em|compra\s+em|estabelecimento\s*:?)\s+([^\.\n]+?)(?:\s+para\s+o\s+cart[ãa]o|\s+no\s+cart[ãa]o|\s+com\s+o?\s*cart[ãa]o|\s+final\s+\d{4}|\s+em\s+\d{1,2}\s*x|\s+em\s+\d{2}\/\d{2}|\s+valor|\s*\.\s*|$)/i,
            // "Compra aprovada no seu cartão ... R$ 48,90 em UBER *TRIP"
            /R\$\s*[\d.,]+\s+(?:aprovad[ao]\s+)?(?:em|no|na)\s+([^\.\n]+?)(?:\s+para\s+o\s+cart[ãa]o|\s+no\s+cart[ãa]o|\s+final\s+\d{4}|\s+em\s+\d{1,2}\s*x|\s+em\s+\d{2}\/\d{2}|\s*\.\s*|$)/i,
            // "Pix enviado de R$ 80,00 para João Silva" / "Você recebeu um Pix de R$ 200,00 de Maria"
            /(?:pix\s+(?:enviado|recebido).*?(?:para|de)|transfer[êe]ncia.*?(?:para|de)|voc[êe]\s+(?:enviou|recebeu).*?(?:para|de))\s+([A-ZÀ-Úa-zà-ú0-9\s\.\*\/\-]{2,45}?)(?:\s+no\s+valor|\s+de\s+R\$|\s+em\s+\d{2}\/\d{2}|\.|$)/i
        ];

        for (const re of patterns) {
            const m = rawText.match(re);
            if (m && m[1]) {
                descricao = m[1].trim();
                break;
            }
        }

        if (!descricao) {
            // Limpa frases padrões de bancos e valores monetários e usa o restante como descrição
            descricao = rawText
                .replace(/\b(\d{1,4})\s+e\s+(\d{2})\b/gi, '')
                .replace(/R\$\s*(\d{1,3}(?:\.\d{3})*,\d{1,2}|\d+(?:[.,]\d{1,2})?)/gi, '')
                .replace(/\b(\d+(?:[.,]\d{1,2})?)\s*(?:reais|real)\b/gi, '')
                .replace(/\b(\d{1,3}(?:\.\d{3})+,\d{1,2}|\d+,\d{1,2})\b/g, '')
                .replace(/\b(compra\s+aprovada|compra\s+no\s+cr[ée]dito|compra\s+no\s+d[ée]bito|aprovada|no\s+seu\s+cart[ãa]o|para\s+o\s+cart[ãa]o|no\s+cart[ãa]o|com\s+final\s+\d{4}|final\s+\d{4}|em\s+\d{1,2}x|no\s+nubank|no\s+c6|no\s+ita[úu]|no\s+inter)\b/gi, '')
                .replace(/\s+/g, ' ')
                .replace(/^[\s\-:,.;]+|[\s\-:,.;]+$/g, '')
                .trim();
        }
    }

    if (!descricao) {
        descricao = entryType === 'receita' ? 'Receita via iPhone' : (paymentChannel === 'conta' ? 'Pix / Débito via iPhone' : 'Compra via iPhone');
    }
    if (descricao.length > 70) {
        descricao = descricao.slice(0, 70).trim();
    }

    // 4. Identificar Banco / Cartão (nome ou final 4 dígitos)
    const bankHint = detectBankHint(combinedContext);
    const mLast4 = combinedContext.match(/(?:final|\*{2,4})\s*(\d{4})\b/i);
    const cardLast4 = mLast4 ? mLast4[1] : null;
    const cardLabel = String(payload.card || payload.cartao || payload.banco || payload.pass || bankHint || '').trim() || null;

    // 5. Data (YYYY-MM-DD)
    let data = brTodayISO();
    const rawDate = payload.date || payload.data;
    if (rawDate) {
        const s = String(rawDate).trim();
        if (/^\d{4}-\d{2}-\d{2}/.test(s)) {
            data = s.slice(0, 10);
        } else if (/^\d{2}\/\d{2}\/\d{4}/.test(s)) {
            const [d, m, y] = s.split('/');
            data = `${y}-${m}-${d}`;
        }
    }

    // 6. Categoria sugerida
    const categoria = payload.category || payload.categoria || inferCategory(`${descricao} ${rawText}`, entryType);

    return {
        entryType,          // 'despesa' | 'receita'
        paymentChannel,     // 'cartao' | 'conta'
        descricao,
        valorTotal: parseFloat((valorTotal || 0).toFixed(2)),
        valorParcela: parseFloat((valorParcela || 0).toFixed(2)),
        parcelas,
        tipo: parcelas > 1 ? 'Parcelado' : 'A vista',
        categoria,
        natureza: 'variavel',
        data,
        bankHint,
        cardLast4,
        cardLabel,
        rawText: rawText || descricao
    };
}
