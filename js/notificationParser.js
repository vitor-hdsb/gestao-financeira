/**
 * NEXUS FINANCE | IPHONE & BANK NOTIFICATION PARSER (notificationParser.js)
 * Interpreta notificações nativas do iOS (titulo, subtitulo, corpo, app, data, remetente, destinatarios, nome),
 * textos extraídos por OCR e gatilhos da Carteira (Apple Pay / Wallet).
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
    { name: 'Nubank', aliases: ['nubank', 'nu', 'roxinho', 'ultravioleta', 'nupagamentos'], re: /\b(nubank|com\.nu\.production|nu\s*pagamentos|nu\s*s\.?a\.?|roxinho|ultravioleta|\bnu\b)\b/i },
    { name: 'C6', aliases: ['c6', 'c6bank', 'carbon', 'c6carbon'], re: /\b(c6\s*bank|com\.c6bank\.app|c6\s*carbon|carbon\s*mastercard|banco\s*c6|\bc6\b)\b/i },
    { name: 'Itaú', aliases: ['itau', 'itaú', 'itaucard', 'personnalite', 'uniclass', 'iti'], re: /\b(itau|itaú|com\.itau|itaucard|personnalit[eé]|uniclass|iti)\b/i },
    { name: 'Inter', aliases: ['inter', 'bancointer'], re: /\b(banco\s*inter|br\.com\.intermedium|inter\s*mastercard|\binter\b)\b/i },
    { name: 'Santander', aliases: ['santander', 'sx', 'unique', 'aadvantage', 'way'], re: /\b(santander|com\.santander\.app|br\.com\.santander\.way|sx\b|unique|aadvantage)\b/i },
    { name: 'Bradesco', aliases: ['bradesco', 'bradescard', 'next'], re: /\b(bradesco|com\.bradesco|bradescard|next\b)\b/i },
    { name: 'Banco do Brasil', aliases: ['bb', 'bancodobrasil', 'ourocard', 'brasil'], re: /\b(banco\s*do\s*brasil|br\.com\.bb\.android|ourocard|\bbb\b)\b/i },
    { name: 'XP', aliases: ['xp', 'xpinvestimentos', 'xpvisa'], re: /\b(xp\s*investimentos|com\.xp\.cartoes|br\.com\.xp|cart[ãa]o\s*xp|xp\s*visa|\bxp\b)\b/i },
    { name: 'BTG', aliases: ['btg', 'btgpactual'], re: /\b(btg\s*pactual|com\.btgpactual|\bbtg\b)\b/i },
    { name: 'Mercado Pago', aliases: ['mercadopago', 'mp'], re: /\b(mercado\s*pago|mercadopago|com\.mercadopago\.wallet)\b/i },
    { name: 'PicPay', aliases: ['picpay'], re: /\b(picpay|com\.picpay)\b/i },
    { name: 'Caixa', aliases: ['caixa', 'cef'], re: /\b(caixa\s*econ[ôo]mica|br\.com\.gabba\.caixa|br\.gov\.caixa|\bcaixa\b)\b/i }
];

// Notificações promocionais, benefícios, segurança, validações ou Pix/transferências que NÃO são uma compra efetivada
const NON_TRANSACTION_PATTERNS = /\b(empr[ée]stimo\s+(?:dispon[íi]vel|pr[ée]-aprovado|pessoal|consignado)|cr[ée]dito\s+pr[ée]-aprovado|limite\s+(?:dispon[íi]vel\s+[ée]\s+de|aumentou|aprovado|pr[ée]-aprovado)|aumente\s+seu\s+limite|aumento\s+de\s+limite|novo\s+limite|sua\s+fatura\s+(?:fechou|vence|est[áa]\s+(?:dispon[íi]vel|fechada|aberta))|fatura\s+(?:fechada|dispon[íi]vel|em\s+aberto)|lembrete\s+de\s+vencimento|parcelamento\s+de\s+fatura|parcele\s+sua\s+fatura|renegoci(?:e|a[çc][ãa]o)|simule\s+(?:agora|seu)|invista\s+(?:a\s+partir\s+de|agora|em)|rendendo\s+\d+%|\d+%\s+do\s+cdi|c[óo]digo\s+de\s+ver(?:i)?fica[çc][ãa]o|c[óo]digo\s+de\s+seguran[çc]a|c[óo]digo\s+de\s+acesso|chave\s+de\s+seguran[çc]a|novo\s+dispositivo|cart[ãa]o\s+verificado|verificado\s+com\s+sucesso|cart[ãa]o\s+adicionado|adicionad[ao]\s+[àa]\s+carteira|[ée]\s+voc[êe]\s+fazendo\s+ess[ae]\s+compra|foi\s+voc[êe]\s+quem\s+fez|voc[êe]\s+reconhece\s+est[ae]\s+compra|reconhece\s+ess[ae]\s+compra|confirme\s+se\s+foi\s+voc[êe]|aprova\s+est[ae]\s+compra|responda\s+sim\s+ou\s+n[ãa]o|valide\s+(?:sua|est[ae])\s+compra|confirme\s+(?:sua|est[ae])\s+compra|suspeita\s+de\s+fraude|compra\s+em\s+an[áa]lise|benef[íi]cios?\s+(?:exclusivos?|do\s+seu|para\s+voc[êe]|dispon[íi]ve(?:l|is)|liberado)|novos?\s+benef[íi]cios?|conhe[çc]a\s+(?:os|seus)\s+benef[íi]cios?|seus\s+benef[íi]cios?|programa\s+de\s+pontos|pontos\s+(?:esfera|livelo|stix|acumulados?|dispon[íi]veis?|a\s+expirar)|resgate\s+(?:seus|de)\s+pontos|cashback\s+(?:de|em|na|no|dispon[íi]vel|liberado|garantido)|ganhe\s+(?:r\$|\d+|cashback|pontos|desconto)|at[ée]\s+\d+%\s+(?:de\s+desconto|off|cashback)|cupom\s+de\s+desconto|oferta\s+(?:especial|imperd[íi]vel|exclusiva|rel[âa]mpago)|promo[çc][ãa]o|black\s+friday|concorra\s+a|sorteio|indique\s+e\s+ganhe|convide\s+(?:seus\s+)?amigos|aproveite\s+(?:essa|esta|a\s+oferta|os\s+benef[íi]cios|para|e\s+garanta)|confira\s+(?:no\s+app|as\s+ofertas|os\s+benef[íi]cios)|saiba\s+mais|n[ãa]o\s+perca|garanta\s+j[áa]|cadastre-se|ative\s+(?:agora|seu\s+benef[íi]cio)|(?:primeira|pr[óo]xima)\s+compra|compra\s+(?:recusada|negada|n[ãa]o\s+autorizada|cancelada)|transa[çc][ãa]o\s+(?:recusada|negada|n[ãa]o\s+autorizada)|saldo\s+insuficiente|cart[ãa]o\s+bloqueado|iof\s+de\s+volta|devolvemos\s+o\s+iof|pix\s+(?:enviado|recebido|realizado|agendado)|transfer[êe]ncia\s+(?:pix|enviada|recebida|realizada)|voc[êe]\s+(?:enviou|recebeu|transferiu)\s+(?:um(?:a)?\s+)?(?:pix|transfer[êe]ncia))\b/i;

// Sinais positivos de que a notificação realmente representa uma COMPRA efetivada
const TRANSACTION_SIGNAL_PATTERNS = /\b(compra|compras|aprovad[ao]|debitad[ao]|passou|gasto|lan[çc]amento|estabelecimento|cart[ãa]o\s+(?:final|virtual|de\s+cr[ée]dito|de\s+d[ée]bito)|com\s+final\s+\d{4}|final\s+\d{4}|aproxima[çc][ãa]o|no\s+cr[ée]dito|no\s+d[ée]bito|mastercard|visa|elo|amex|hipercard|apple\s*pay|google\s*pay)\b/i;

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
    const m = s.match(/(\d{1,3}(?:\.\d{3})+(?:,\d{1,2})?|\d{1,3}(?:,\d{3})+(?:\.\d{1,2})?|\d+[.,]\d{1,2}|\d+)/);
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
    } else if (/^\d{1,3}(\.\d{3})+$/.test(s)) {
        // Ex.: "1.200" ou "15.000" em formato brasileiro sem centavos
        s = s.replace(/\./g, '');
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
 * Busca um campo no payload aceitando variações com/sem acento e maiúsculas/minúsculas.
 */
function pickField(obj, keys) {
    if (!obj || typeof obj !== 'object') return '';
    for (const k of keys) {
        if (obj[k] !== undefined && obj[k] !== null && String(obj[k]).trim() !== '') {
            return String(obj[k]).trim();
        }
    }
    // Busca case-insensitive e sem acento
    const norm = (s) => String(s).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]/g, '');
    const targetSet = new Set(keys.map(norm));
    for (const [actualKey, val] of Object.entries(obj)) {
        if (val !== undefined && val !== null && String(val).trim() !== '' && targetSet.has(norm(actualKey))) {
            return String(val).trim();
        }
    }
    return '';
}

/**
 * Recebe um payload flexível:
 * - Notificação nativa do iOS: { titulo, subtitulo, corpo, app, data, remetente, destinatarios, conteudo, nome }
 * - Gatilho Carteira (Apple Pay): { merchant, amount, card }
 * - Texto livre / OCR / Voz: { text }
 */
export function parseBankNotification(input = {}) {
    const payload = typeof input === 'string' ? { text: input } : (input || {});

    // Variáveis nativas do gatilho de Notificação do iOS e do Android (MacroDroid / Tasker / Notification Forwarder)
    const notifTitle = pickField(payload, ['titulo', 'título', 'title', 'not_title', 'notification_title', 'android.title']);
    const notifSubtitle = pickField(payload, ['subtitulo', 'subtítulo', 'subtitle', 'subtext', 'not_sub_text', 'notification_subtext']);
    const notifBody = pickField(payload, ['corpo', 'body', 'conteudo', 'conteúdo', 'conteudoAssociado', 'associatedContent', 'not_big_text', 'big_text', 'not_text', 'notification_text', 'android.bigText', 'android.text', 'ticker', 'not_ticker']);
    const notifPackage = pickField(payload, ['pacote', 'package', 'package_name', 'not_app_package', 'app_package']);
    const notifApp = [
        pickField(payload, ['app', 'aplicativo', 'application', 'app_name', 'not_app_name']),
        notifPackage
    ].filter(Boolean).join(' ').trim();
    const notifSender = pickField(payload, ['remetente', 'sender']);
    const notifRecipients = pickField(payload, ['destinatarios', 'destinatários', 'destinatario', 'recipients']);
    const notifName = pickField(payload, ['nome', 'name']);

    const explicitText = pickField(payload, ['text', 'texto', 'mensagem', 'message', 'raw']);

    // Texto consolidado da notificação (Título + Subtítulo + Corpo + Texto explícito)
    const rawText = cleanOcrText(
        [notifTitle, notifSubtitle, notifBody, explicitText].filter(Boolean).join('. ')
    );

    const cardField = pickField(payload, ['card', 'cartao', 'cartão', 'banco', 'bank', 'pass']);
    const merchantField = pickField(payload, ['merchant', 'estabelecimento', 'descricao', 'descrição', 'description']);
    const hasExplicitStructuredPurchase = Boolean(merchantField && (payload.amount ?? payload.valor ?? payload.value));
    const isWalletApp = /\b(wallet|carteira|google\s*pay|apple\s*pay)\b/i.test(notifApp);
    const hasTransactionSignal = payload.manual === true
        || hasExplicitStructuredPurchase
        || isWalletApp
        || TRANSACTION_SIGNAL_PATTERNS.test(`${notifTitle} ${notifSubtitle} ${rawText}`);
    const isNonTransaction = NON_TRANSACTION_PATTERNS.test(rawText) || !hasTransactionSignal;

    const combinedContext = [
        notifApp,
        cardField,
        rawText,
        merchantField,
        notifName
    ].filter(Boolean).join(' ').trim();

    // 1. Identificar Tipo (Receita vs Despesa) e Canal (Cartão de Crédito vs Conta Corrente/Pix/Débito)
    let entryType = 'despesa';
    let paymentChannel = 'cartao'; // 'cartao' ou 'conta'

    const explicitType = pickField(payload, ['type', 'tipo']).toLowerCase();
    const headerSignal = `${notifTitle} ${notifSubtitle}`.toLowerCase();

    if (explicitType === 'receita' || explicitType === 'entrada' || explicitType === 'income') {
        entryType = 'receita';
        paymentChannel = 'conta';
    } else if (explicitType === 'pix' || explicitType === 'debito' || explicitType === 'débito' || explicitType === 'conta') {
        entryType = 'despesa';
        paymentChannel = 'conta';
    } else if (explicitType === 'cartao' || explicitType === 'cartão' || explicitType === 'credito' || explicitType === 'crédito') {
        entryType = 'despesa';
        paymentChannel = 'cartao';
    } else {
        // Classificação inteligente pelo Título, Subtítulo e Corpo da Notificação
        const checkText = `${headerSignal} ${rawText}`;
        if (/\b(pix\s+recebido|recebeu\s+um\s+pix|transfer[êe]ncia\s+recebida|voc[êe]\s+recebeu|valor\s+recebido|dep[óo]sito\s+recebido|pagamento\s+recebido|estorno\s+de|reembolso)\b/i.test(checkText)) {
            entryType = 'receita';
            paymentChannel = 'conta';
        } else if (/\b(d[ée]bito|conta\s+corrente|pix\s+enviado|transfer[êe]ncia\s+pix|transfer[êe]ncia\s+enviada|transfer[êe]ncia\s+realizada|enviou\s+um\s+pix|voc[êe]\s+enviou|realizou\s+um\s+pix|pix\s+realizado|pix\s+para|boleto\s+pago|pagamento\s+de\s+boleto|pagamento\s+efetuado|pagamento\s+realizado|saque)\b/i.test(checkText) && !/\bpix\s+no\s+cr[ée]dito\b/i.test(checkText)) {
            entryType = 'despesa';
            paymentChannel = 'conta';
        } else if (/\b(cr[ée]dito|cart[ãa]o|virtual|fatura|parcela|aproxima[çc][ãa]o|apple\s*pay)\b/i.test(checkText)) {
            entryType = 'despesa';
            paymentChannel = 'cartao';
        }
    }

    // 2. Identificar Valor e Parcelas
    let parcelas = parseInt(pickField(payload, ['installments', 'parcelas']), 10) || 1;
    let valorTotal = parseCurrencyNumber(payload.amount ?? payload.valor ?? payload.value);
    let valorParcela = valorTotal;

    if (rawText) {
        // Caso A: "3x de R$ 50,00" ou "em 3x de US$ 50.00" (exige símbolo de moeda explícito)
        const mParcelaValor = rawText.match(/(\d{1,2})\s*x\s*de\s*(?:R\$|US\$|\$|€|BRL|USD|EUR)\s*(\d{1,3}(?:[.,]\d{3})*[.,]\d{1,2}|\d+(?:[.,]\d{1,2})?)/i);
        // Caso B: "R$ 300,00 em 3x" ou "parcelado em 3x" ou "3 parcelas"
        const mEmParcelas = rawText.match(/(?:em|parcelado\s+em)\s+(\d{1,2})\s*(?:x|parcelas?)\b/i)
            || rawText.match(/\b(\d{1,2})\s*x\s+(?:sem\s+juros|no\s+cart[ãa]o|no\s+cr[ée]dito)\b/i);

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
                // Só aceita valor quando houver cifrão/moeda explícita (R$, US$, $, €, BRL, USD, EUR)
                // para nunca confundir número de cartão, série ou protocolo com valor de compra.
                const mCurrency = rawText.match(/(?:R\$|US\$|\$|€|BRL|USD|EUR)\s*(\d{1,3}(?:[.,]\d{3})*[.,]\d{1,2}|\d+(?:[.,]\d{1,2})?)/i);
                if (mCurrency) {
                    valorTotal = parseCurrencyNumber(mCurrency[1]);
                }
            }
            valorParcela = parcelas > 1 ? parseFloat((valorTotal / parcelas).toFixed(2)) : valorTotal;
        }
    } else if (parcelas > 1 && valorTotal > 0) {
        valorParcela = parseFloat((valorTotal / parcelas).toFixed(2));
    }

    // 3. Identificar Estabelecimento / Destinatário / Remetente
    let descricao = merchantField;

    if (!descricao && rawText) {
        // Remove trechos de data e hora ("em 21/11/26", "às 13:45") para nunca confundir a data com o nome da loja
        const textWithoutDateTime = rawText
            .replace(/,?\s*\bem\s+\d{1,2}\/\d{1,2}(?:\/\d{2,4})?/gi, '')
            .replace(/,?\s*[àa]s\s+\d{1,2}[h:]\d{2}(?::\d{2})?/gi, '');

        const patterns = [
            // "Compra de R$ 48,90 APROVADA em IFOOD *IFOOD para o cartão..."
            /(?:aprovad[ao]\s+em|compra\s+em|estabelecimento\s*:?)\s+(?!\d{1,2}\/\d{1,2})([^\.\n]+?)(?:,?\s+aprovad[ao]|\s+para\s+o\s+cart[ãa]o|\s+no\s+cart[ãa]o|\s+com\s+o?\s*cart[ãa]o|\s+cart[ãa]o\s+virtual|\s+final\s+\d{4}|\s+em\s+\d{1,2}\s*x|\s+valor|\s*\.\s*|$)/i,
            // "Compra no cartão final 8431, de R$ 48,00, em FABIANA GONCALV, aprovada."
            /R\$\s*\d+(?:[.,]\d+)*(?:,?\s+em\s+\d{1,2}\s*x)?,?\s+(?:aprovad[ao]\s+)?(?:em|no|na)\s+(?!\d{1,2}\/\d{1,2})([^\.\n]+?)(?:,?\s+aprovad[ao]|\s+para\s+o\s+cart[ãa]o|\s+no\s+cart[ãa]o|\s+cart[ãa]o\s+virtual|\s+final\s+\d{4}|\s+em\s+\d{1,2}\s*x|\s*\.\s*|$)/i,
            // "Pix enviado de R$ 80,00 para João Silva" / "Você recebeu um Pix de R$ 200,00 de Maria"
            /(?:pix\s+(?:enviado|recebido|realizado).*?(?:para|de)|transfer[êe]ncia.*?(?:para|de)|voc[êe]\s+(?:enviou|recebeu|transferiu).*?(?:para|de)|pagamento\s+para)\s+([A-ZÀ-Úa-zà-ú0-9\s\.\*\/\-]{2,50}?)(?:\s+no\s+valor|\s+de\s+R\$|\s+em\s+\d{2}\/\d{2}|\s+[àa]s\s+\d{1,2}:\d{2}|\.|$)/i
        ];

        for (const re of patterns) {
            const m = textWithoutDateTime.match(re);
            if (m && m[1]) {
                descricao = m[1].replace(/,?\s*aprovad[ao]s?$/i, '').replace(/^[\s\-:,.;]+|[\s\-:,.;]+$/g, '').trim();
                if (descricao) break;
            }
        }

        // Se veio da Carteira (Apple Wallet / Google Pay), o nome da loja pode vir no Subtítulo (ex.: titulo="Itau", subtitulo="MP * Barmeritus") ou no Título
        if (!descricao && notifSubtitle) {
            const isGenericSubtitle = /^(compra|transa[çc][ãa]o|pagamento|transfer[êe]ncia|pix|aviso|alerta|notifica[çc][ãa]o|carteira|cart[ãa]o(\s+virtual|\s+de\s+cr[ée]dito|\s+de\s+d[ée]bito)?|google\s*pay|google\s*wallet|apple\s*pay|nubank|c6|santander|ita[úu]|inter|bradesco|banco\s*do\s*brasil|picpay|mercado\s*pago)$/i.test(notifSubtitle.trim())
                || /R\$\s*\d/i.test(notifSubtitle);
            if (!isGenericSubtitle && notifSubtitle.trim().length >= 2) {
                descricao = notifSubtitle.trim();
            }
        }

        if (!descricao && notifTitle) {
            const isGenericTitle = /^(compra|transa[çc][ãa]o|pagamento|transfer[êe]ncia|pix|aviso|alerta|notifica[çc][ãa]o|carteira|google\s*pay|google\s*wallet|apple\s*pay|nubank|c6|santander|ita[úu]|inter|bradesco|banco\s*do\s*brasil|picpay|mercado\s*pago)/i.test(notifTitle.trim())
                || /R\$\s*\d/i.test(notifTitle);
            if (!isGenericTitle && notifTitle.trim().length >= 2) {
                descricao = notifTitle.trim();
            }
        }

        // Se a notificação trouxe remetente/destinatário explícito (ex.: Pix)
        if (!descricao) {
            if (entryType === 'receita' && notifSender) {
                descricao = `Pix - ${notifSender}`;
            } else if (paymentChannel === 'conta' && notifRecipients) {
                descricao = `Pix - ${notifRecipients}`;
            }
        }

        if (!descricao) {
            // Usa o corpo limpo sem jargões bancários
            const sourceForDesc = notifBody || rawText;
            descricao = sourceForDesc
                .replace(/\b(\d{1,4})\s+e\s+(\d{2})\b/gi, '')
                .replace(/R\$\s*(\d{1,3}(?:\.\d{3})*,\d{1,2}|\d+(?:[.,]\d{1,2})?)/gi, '')
                .replace(/\b(\d+(?:[.,]\d{1,2})?)\s*(?:reais|real)\b/gi, '')
                .replace(/\b(\d{1,3}(?:\.\d{3})+,\d{1,2}|\d+,\d{1,2})\b/g, '')
                .replace(/\b(compra\s+aprovada|compra\s+no\s+cr[ée]dito|compra\s+no\s+d[ée]bito|aprovada|no\s+seu\s+cart[ãa]o|para\s+o\s+cart[ãa]o|no\s+cart[ãa]o|cart[ãa]o\s+virtual|com\s+final\s+\d{4}|final\s+\d{4}|em\s+\d{1,2}x|no\s+nubank|no\s+c6|no\s+ita[úu]|no\s+inter)\b/gi, '')
                .replace(/\s+/g, ' ')
                .replace(/^[\s\-:,.;]+|[\s\-:,.;]+$/g, '')
                .trim();
        }
    }

    if (!descricao) {
        descricao = entryType === 'receita' ? 'Pix / Entrada via iPhone' : (paymentChannel === 'conta' ? 'Pix / Débito via iPhone' : 'Compra via iPhone');
    }
    if (descricao.length > 70) {
        descricao = descricao.slice(0, 70).trim();
    }

    // 4. Identificar Banco / Cartão (prioriza o campo `app` e `card` da notificação/Apple Pay do iOS!)
    const bankHint = detectBankHint(cardField) || detectBankHint(notifApp) || detectBankHint(combinedContext);
    const mLast4 = combinedContext.match(/(?:final|terminado\s+em|[\*\u2022\u00b7•]{2,4})\s*(\d{4})\b/i)
        || cardField.match(/(\d{4})\s*\)?$/);
    const cardLast4 = mLast4 ? mLast4[1] : null;
    const cardLabel = cardField || notifApp || bankHint || null;

    // 5. Data (YYYY-MM-DD)
    let data = brTodayISO();
    const rawDate = pickField(payload, ['date', 'data']);
    if (rawDate) {
        const mIso = rawDate.match(/^(\d{4})-(\d{2})-(\d{2})/);
        const mBr = rawDate.match(/(\d{2})\/(\d{2})\/(\d{4})/);
        if (mIso) {
            data = `${mIso[1]}-${mIso[2]}-${mIso[3]}`;
        } else if (mBr) {
            data = `${mBr[3]}-${mBr[2]}-${mBr[1]}`;
        }
    }

    // 6. Categoria sugerida
    const categoria = pickField(payload, ['category', 'categoria']) || inferCategory(`${descricao} ${rawText}`, entryType);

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
        rawText: rawText || descricao,
        ignorado: isNonTransaction
    };
}
