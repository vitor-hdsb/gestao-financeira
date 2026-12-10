/**
 * NEXUS FINANCE | STATE MANAGEMENT & STORAGE (state.js)
 * Gerenciamento de estado global com persistência automática e dados demonstrativos.
 * V2: Suporte a Contas Correntes, Receitas/Entradas e classificação Fixo vs Variável.
 * V3.1: Proteção contra sobrescrita da nuvem, save com debounce, normalização de dados,
 *       datas em fuso local e exportação segura.
 */

import { db, doc, setDoc, getDoc, collection, getDocs, deleteDoc, onSnapshot } from './firebase.js';
import { localISODate, localMonth, offsetMonth, shiftDateMonths, stripUndefined } from './utils.js';
import { DEFAULT_CATEGORY_BUDGETS } from './aiAdvisor.js';

const STORAGE_KEY = 'NEXUS_FINANCE_DATA_V1';
const OWNER_KEY = 'NEXUS_FINANCE_OWNER';
const CLOUD_SAVE_DELAY_MS = 600;
const MAX_DOC_BYTES = 900 * 1024; // limite do Firestore é 1 MiB por documento

function generateWebhookToken() {
    const chars = 'abcdefghijklmnopqrstuvwxyz0123456789';
    let token = 'nxf_';
    for (let i = 0; i < 24; i++) {
        token += chars[Math.floor(Math.random() * chars.length)];
    }
    return token;
}

// Estado inicial padrão (vazio). É função para que o mês atual nunca fique "congelado".
function makeDefaultState() {
    return {
        config: {
            mesAtual: localMonth(),
            simTaxa: 0.85,
            simTaxaTipo: 'am',
            simAporte: 1500,
            webhookToken: generateWebhookToken(),
            webhookModo: 'direto', // 'direto' (lança na hora) ou 'revisar' (vai para fila de revisão/rateio)
            webhookCartaoPadrao: '',
            webhookContaPadrao: '',
            orcamentosCategorias: { ...DEFAULT_CATEGORY_BUDGETS },
            geminiApiKey: ''
        },
        contas: [],
        receitas: [],
        cartoes: [],
        despesas: [],
        investimentos: [],
        beneficios: {
            vaCarga: 800.00,
            vrCarga: 1000.00,
            diasUteis: 22,
            diasPassados: 10
        },
        vavrGastos: [],
        pessoasPorMes: {},
        webhookPendentes: [],
        webhookNotificacoes: [],
        webhookRecusadas: []
    };
}

const ARRAY_KEYS = ['contas', 'receitas', 'cartoes', 'despesas', 'investimentos', 'vavrGastos', 'webhookPendentes', 'webhookNotificacoes', 'webhookRecusadas'];

/**
 * Normaliza qualquer dado vindo da nuvem / localStorage / backup JSON:
 * merge profundo com o padrão, arrays garantidos e migração de campos legados.
 */
function normalizeData(parsed) {
    const base = makeDefaultState();
    const src = (parsed && typeof parsed === 'object') ? parsed : {};
    const out = {
        ...base,
        ...src,
        config: {
            ...base.config,
            ...(src.config || {}),
            orcamentosCategorias: {
                ...DEFAULT_CATEGORY_BUDGETS,
                ...((src.config && typeof src.config.orcamentosCategorias === 'object') ? src.config.orcamentosCategorias : {})
            }
        },
        beneficios: { ...base.beneficios, ...(src.beneficios || {}) },
        pessoasPorMes: (src.pessoasPorMes && typeof src.pessoasPorMes === 'object') ? src.pessoasPorMes : {}
    };
    if (!out.config.webhookToken || typeof out.config.webhookToken !== 'string' || out.config.webhookToken.length < 16) {
        out.config.webhookToken = generateWebhookToken();
    }
    if (out.config.webhookModo !== 'revisar' && out.config.webhookModo !== 'direto') {
        out.config.webhookModo = 'direto';
    }
    const mesHoje = localMonth();
    const minMes = offsetMonth(mesHoje, -3);
    const maxMes = offsetMonth(mesHoje, 6);
    if (typeof out.config.mesAtual !== 'string' || out.config.mesAtual < minMes || out.config.mesAtual > maxMes) {
        out.config.mesAtual = mesHoje;
    }
    ARRAY_KEYS.forEach(k => {
        out[k] = Array.isArray(out[k]) ? out[k].filter(item => item && typeof item === 'object') : [];
    });

    const fallbackDate = localISODate();
    out.despesas.forEach(d => {
        if (typeof d.data !== 'string' || d.data.length < 7) d.data = fallbackDate;
        if (d.natureza === undefined) d.natureza = d.fixo ? 'fixo_absoluto' : 'variavel';
        else if (d.natureza === 'Fixo') d.natureza = 'fixo_absoluto';
        else if (d.natureza === 'Variável') d.natureza = 'variavel';
        if (!d.valoresMensais || typeof d.valoresMensais !== 'object') d.valoresMensais = {};
        // Conserta texto UTF-8 lido como Latin-1 (só quando há sinais claros de "mojibake")
        if (typeof d.cat === 'string' && /[ÃÂ]/.test(d.cat)) {
            try { d.cat = decodeURIComponent(escape(d.cat)); } catch (e) { /* mantém original */ }
        }
        if (d.parcelas > 1 && d.tipo === 'Fixo') d.tipo = 'Parcelado';
        d.valorTotal = parseFloat(d.valorTotal) || 0;
        d.valorParcela = Number.isFinite(parseFloat(d.valorParcela)) ? parseFloat(d.valorParcela) : d.valorTotal;
        d.parcelas = parseInt(d.parcelas) || 1;
    });

    out.cartoes.forEach(c => {
        if (c.diaFechamento === undefined && c.fechamento !== undefined) c.diaFechamento = c.fechamento;
        if (c.diaVencimento === undefined && c.vencimento !== undefined) c.diaVencimento = c.vencimento;
        if (!c.rateioPadrao && (/santander/i.test(c.nome || '') || /8431/.test(c.apelidos || ''))) {
            c.rateioPadrao = { meu: 40, Rafael: 60 };
        }
    });

    out.receitas.forEach(r => {
        if (typeof r.data !== 'string' || r.data.length < 7) r.data = fallbackDate;
        r.valor = parseFloat(r.valor) || 0;
    });
    out.investimentos.forEach(i => {
        if (typeof i.data !== 'string' || i.data.length < 7) i.data = fallbackDate;
        i.valor = parseFloat(i.valor) || 0;
    });
    out.vavrGastos.forEach(v => {
        if (typeof v.data !== 'string' || v.data.length < 7) v.data = fallbackDate;
        v.valor = parseFloat(v.valor) || 0;
    });
    return out;
}

function csvField(value) {
    let s = String(value ?? '');
    if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; // evita injeção de fórmula no Excel
    return `"${s.replace(/"/g, '""')}"`;
}

function downloadBlob(content, mime, filename) {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
}

class StateManager {
    constructor() {
        this.data = makeDefaultState();
        this.listeners = [];
        this.userId = null;
        this.cloudReady = true;     // false = dados da nuvem NÃO foram carregados -> nunca gravar
        this.onNotice = null;       // callback (mensagem, tipo) para avisar o usuário
        this._cloudTimer = null;
        this._cloudDirty = false;

        if (typeof window !== 'undefined') {
            const flush = () => this.flushCloud();
            window.addEventListener('pagehide', flush);
            document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flush(); });
        }
    }

    normalizeData(parsed) {
        return normalizeData(parsed);
    }

    notice(msg, type = 'error') {
        const logFn = type === 'error' ? 'error' : (type === 'info' ? 'info' : 'warn');
        console[logFn](msg);
        if (typeof this.onNotice === 'function') this.onNotice(msg, type);
    }

    async init(userId) {
        this.userId = userId;
        await this.loadFromCloud();
        this.setupWebhookInboxListener();
    }

    async loadFromCloud() {
        // 1. Carrega imediatamente o backup local (se pertencer a este usuário ou não tiver dono)
        let hasLocal = false;
        try {
            const saved = localStorage.getItem(STORAGE_KEY);
            const owner = localStorage.getItem(OWNER_KEY);
            if (saved && (!owner || !this.userId || owner === this.userId)) {
                this.data = normalizeData(JSON.parse(saved));
                hasLocal = true;
            }
        } catch (err) {
            console.warn('Erro ao ler cache local:', err);
        }

        if (!this.userId || !db) {
            this.cloudReady = false;
            this.notifyListeners();
            return;
        }

        let migrated = false;
        let tokenGeneratedNow = false;
        try {
            const docSnap = await getDoc(doc(db, 'users', this.userId));
            if (docSnap.exists()) {
                const rawCloud = docSnap.data();
                const hadToken = Boolean(rawCloud?.config?.webhookToken && rawCloud.config.webhookToken.length >= 16);
                this.data = normalizeData(rawCloud);
                if (!hadToken) tokenGeneratedNow = true;
                try {
                    localStorage.setItem(STORAGE_KEY, JSON.stringify(this.data));
                    localStorage.setItem(OWNER_KEY, this.userId);
                } catch (err) { /* ignore quota error */ }
            } else {
                tokenGeneratedNow = true;
                if (hasLocal) migrated = true;
            }
            this.cloudReady = true;
        } catch (e) {
            this.cloudReady = false;
            this.notice('Sem conexão com a nuvem no momento (' + (e.code || 'offline') + '). Exibindo cópia local deste aparelho.', 'warn');
        }
        if ((migrated || tokenGeneratedNow) && this.cloudReady) {
            this.save();
            this.flushCloud();
        }
        this.notifyListeners();
    }

    setupWebhookInboxListener() {
        if (!this.userId || !db) return;
        if (this._unsubscribeInbox) {
            try { this._unsubscribeInbox(); } catch (_) {}
        }
        if (!this._processedInboxIds) this._processedInboxIds = new Set();

        try {
            const inboxCol = collection(db, 'users', this.userId, 'webhook_inbox');
            this._unsubscribeInbox = onSnapshot(inboxCol, (snapshot) => {
                if (snapshot.empty) return;
                let addedDirectCount = 0;
                let addedReviewCount = 0;
                let lastSummary = '';

                this.batch(() => {
                    snapshot.docs.forEach((docSnap) => {
                        const inboxId = docSnap.id;
                        if (this._processedInboxIds.has(inboxId)) return;
                        this._processedInboxIds.add(inboxId);

                        const tx = docSnap.data() || {};
                        const res = this.ingestWebhookTransaction(tx, inboxId);
                        if (res.mode === 'direto') {
                            addedDirectCount++;
                            lastSummary = res.summary;
                        } else if (res.mode === 'revisar') {
                            addedReviewCount++;
                            lastSummary = res.summary;
                        }

                        // Remove da fila da nuvem após incorporar no estado do usuário
                        deleteDoc(doc(db, 'users', this.userId, 'webhook_inbox', inboxId)).catch(err => {
                            console.warn('Erro ao limpar item processado da webhook_inbox:', err);
                        });
                    });
                });

                this.flushCloud();

                if (addedDirectCount === 1) {
                    this.notice(`📱 Lançado via iPhone: ${lastSummary}`, 'info');
                } else if (addedDirectCount > 1) {
                    this.notice(`📱 ${addedDirectCount} lançamentos do iPhone adicionados automaticamente!`, 'info');
                }
                if (addedReviewCount > 0) {
                    this.notice(`📱 ${addedReviewCount} lançamento(s) do iPhone aguardando revisão em "iPhone Sync".`, 'info');
                }
            }, (err) => {
                console.warn('Listener webhook_inbox indisponível:', err.code || err.message);
            });
        } catch (err) {
            console.warn('Falha ao iniciar listener webhook_inbox:', err);
        }

        // Limpeza automática de webhook_logs: mantém apenas as 30 últimas notificações e no máximo 10 dias
        this.pruneWebhookLogs();
    }

    async pruneWebhookLogs() {
        if (!db || !this.userId) return;
        try {
            const logsCol = collection(db, 'users', this.userId, 'webhook_logs');
            const snap = await getDocs(logsCol);
            if (snap.empty) return;

            const nowMs = Date.now();
            const entries = snap.docs.map(d => {
                const data = d.data() || {};
                return {
                    id: d.id,
                    createdAtMs: Number(data.createdAtMs) || 0,
                    expiresAtMs: Number(data.expiresAtMs) || 0
                };
            });

            // Ordena do mais recente para o mais antigo
            entries.sort((a, b) => b.createdAtMs - a.createdAtMs);

            entries.forEach((entry, idx) => {
                const expired = entry.expiresAtMs > 0 && entry.expiresAtMs < nowMs;
                const overLimit = idx >= 30;
                if (expired || overLimit) {
                    deleteDoc(doc(db, 'users', this.userId, 'webhook_logs', entry.id)).catch(() => {});
                }
            });
        } catch (err) {
            console.warn('Falha ao limpar webhook_logs:', err.code || err.message);
        }
    }

    /**
     * Encontra (ou cria, se necessário) o Cartão ou Conta correspondente ao lançamento vindo do iPhone.
     * Suporta:
     * 1) Últimos 4 dígitos do cartão físico, virtual ou Apple Pay (em `c.apelidos` ou `c.nome`)
     * 2) Apelidos customizados configurados no cartão/conta (`c.apelidos`, ex: "1234, 5678, Carbon")
     * 3) Famílias de sinônimos de bancos (ex: "C6 Carbon", "C6 Bank" <-> "C6"; "Ultravioleta", "Roxinho", "Nu" <-> "Nubank")
     */
    resolveWebhookOrigin(tx) {
        const norm = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();
        const rawHint = norm(tx.bankHint);
        const rawLabel = norm(tx.cardLabel);
        const last4 = String(tx.cardLast4 || '').trim();
        const isConta = tx.entryType === 'receita' || tx.paymentChannel === 'conta';

        const BANK_FAMILIES = [
            ['nubank', 'nu', 'roxinho', 'ultravioleta', 'nupagamentos'],
            ['c6', 'c6bank', 'carbon', 'c6carbon'],
            ['itau', 'itaucard', 'personnalite', 'uniclass', 'iti'],
            ['inter', 'bancointer'],
            ['santander', 'sx', 'unique', 'aadvantage'],
            ['bradesco', 'bradescard', 'next'],
            ['bb', 'bancodobrasil', 'ourocard', 'brasil'],
            ['xp', 'xpinvestimentos'],
            ['btg', 'btgpactual'],
            ['mercadopago'],
            ['picpay'],
            ['caixa', 'cef']
        ];

        // Descobre todos os termos equivalentes ao banco/cartão recebido do iPhone
        const searchTokens = new Set();
        [rawHint, rawLabel].filter(Boolean).forEach(str => {
            searchTokens.add(str);
            str.split(/[\s\-_,.;/()•*]+/).filter(w => w.length >= 2 && !['cartao', 'card', 'banco', 'bank', 'credito', 'debito', 'mastercard', 'visa', 'elo', 'final'].includes(w))
                .forEach(w => searchTokens.add(w));
        });
        for (const fam of BANK_FAMILIES) {
            if (fam.some(term => searchTokens.has(term) || rawHint.includes(term) || rawLabel.includes(term))) {
                fam.forEach(term => searchTokens.add(term));
            }
        }

        const itemMatches = (item) => {
            const haystack = norm([item.nome, item.banco, item.apelidos].filter(Boolean).join(' '));
            const aliasList = norm(item.apelidos || '').split(/[\s,;]+/).filter(Boolean);

            // 1º: Bate pelos 4 últimos dígitos (físico, virtual ou Apple Pay)?
            if (last4 && (aliasList.includes(last4) || haystack.includes(last4))) {
                return 3; // prioridade máxima
            }
            // 2º: Bate com algum apelido explícito cadastrado pelo usuário?
            for (const al of aliasList) {
                if (al.length >= 2 && (searchTokens.has(al) || rawLabel.includes(al) || rawHint.includes(al))) {
                    return 2;
                }
            }
            // 3º: Bate pelo nome do banco ou família de sinônimos?
            const words = haystack.split(/[\s\-_,.;/()]+/).filter(Boolean);
            for (const tok of searchTokens) {
                if (words.includes(tok) || (tok.length >= 3 && haystack.includes(tok))) {
                    return 1;
                }
            }
            return 0;
        };

        const pickBest = (list) => {
            let best = null;
            let bestScore = 0;
            for (const item of list) {
                const score = itemMatches(item);
                if (score > bestScore) {
                    bestScore = score;
                    best = item;
                }
            }
            return best;
        };

        if (isConta) {
            const matchedConta = pickBest(this.data.contas);
            if (matchedConta) return matchedConta.id;

            const padrao = this.data.config.webhookContaPadrao;
            if (padrao && this.data.contas.some(c => c.id === padrao)) return padrao;
            return null;
        } else {
            const matchedCard = pickBest(this.data.cartoes);
            if (matchedCard) return matchedCard.id;

            // Se o usuário NÃO tem cartão de crédito desse banco (ex.: Itaú), mas TEM Conta Corrente desse banco,
            // vincula diretamente à Conta Corrente (Débito) em vez de criar um cartão de crédito inexistente!
            const matchedConta = pickBest(this.data.contas);
            if (matchedConta) return matchedConta.id;

            const padrao = this.data.config.webhookCartaoPadrao;
            if (padrao && this.data.cartoes.some(c => c.id === padrao)) return padrao;

            // Não assume o 1º cartão nem cria um cartão fantasma: retorna null para o usuário associar manualmente
            return null;
        }
    }

    /**
     * Retorna o rateio padrão configurado para o cartão ou conta (ex.: Santander -> { meu: 40, Rafael: 60 }).
     */
    getRateioPadraoOrigem(origemId) {
        if (!origemId) return { meu: 100 };
        const card = this.data.cartoes.find(c => c.id === origemId);
        if (card) {
            if (card.rateioPadrao && typeof card.rateioPadrao === 'object') {
                return { ...card.rateioPadrao };
            }
            if (/santander/i.test(card.nome || '') || /8431/.test(card.apelidos || '')) {
                return { meu: 40, Rafael: 60 };
            }
        }
        const conta = this.data.contas.find(c => c.id === origemId);
        if (conta) {
            if (conta.rateioPadrao && typeof conta.rateioPadrao === 'object') {
                return { ...conta.rateioPadrao };
            }
            if (/santander/i.test(conta.nome || '') || /santander/i.test(conta.banco || '')) {
                return { meu: 40, Rafael: 60 };
            }
        }
        return { meu: 100 };
    }

    _ensurePessoasFromRateio(mes, rateio) {
        if (!mes || !rateio || typeof rateio !== 'object') return;
        if (!this.data.pessoasPorMes) this.data.pessoasPorMes = {};
        if (!Array.isArray(this.data.pessoasPorMes[mes])) this.data.pessoasPorMes[mes] = [];
        for (const pessoa of Object.keys(rateio)) {
            if (pessoa !== 'meu' && !this.data.pessoasPorMes[mes].includes(pessoa)) {
                this.data.pessoasPorMes[mes].push(pessoa);
            }
        }
    }

    ingestWebhookTransaction(tx, inboxId = null) {
        const valorTotal = parseFloat(tx.valorTotal) || 0;
        const parcelas = Math.max(1, parseInt(tx.parcelas, 10) || 1);
        const valorParcela = Number.isFinite(parseFloat(tx.valorParcela)) && parseFloat(tx.valorParcela) > 0
            ? parseFloat(tx.valorParcela)
            : parseFloat((valorTotal / parcelas).toFixed(2));
        const data = (typeof tx.data === 'string' && tx.data.length >= 10) ? tx.data.slice(0, 10) : localISODate();
        const descricao = String(tx.descricao || 'Compra via iPhone').trim();
        const categoria = String(tx.categoria || 'Outros').trim();
        const entryType = tx.entryType === 'receita' ? 'receita' : 'despesa';
        const paymentChannel = tx.paymentChannel === 'conta' ? 'conta' : 'cartao';

        const valorFmt = valorTotal.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
        const summary = `${descricao} (${valorFmt})`;

        // Se foi filtrada pelo servidor/parser por não ser uma compra efetivada, registra em webhookRecusadas
        if (tx.ignorado) {
            if (!Array.isArray(this.data.webhookRecusadas)) this.data.webhookRecusadas = [];
            const existsRec = inboxId && this.data.webhookRecusadas.some(r => r.inboxId === inboxId);
            if (!existsRec) {
                this.data.webhookRecusadas.unshift({
                    id: 'whr_' + Date.now() + Math.random().toString(36).slice(2, 6),
                    inboxId: inboxId || null,
                    descricao,
                    valorTotal,
                    data,
                    bankHint: tx.bankHint || '',
                    rawText: tx.rawText || '',
                    motivo: tx.motivoIgnorado || 'Não é uma compra efetivada',
                    createdAt: new Date().toISOString()
                });
                if (this.data.webhookRecusadas.length > 50) {
                    this.data.webhookRecusadas = this.data.webhookRecusadas.slice(0, 50);
                }
            }
            return { mode: 'recusado', summary };
        }

        const origemId = tx.origemId || this.resolveWebhookOrigin({ ...tx, entryType, paymentChannel });
        const origemNaoIdentificada = !origemId;
        const nowMs = Date.now();

        // Deduplicação inteligente (janela de 3 minutos):
        // Se você pagar por aproximação (Apple Pay) e 2 segundos depois chegar a notificação do app do banco
        // para a mesma compra, evita duplicar e apenas enriquece as parcelas/origem se necessário.
        if (entryType === 'despesa') {
            const recentDup = this.data.despesas.find(d =>
                d.origem === 'iphone' &&
                d.data === data &&
                Math.abs((parseFloat(d.valorTotal) || 0) - valorTotal) < 0.01 &&
                d.createdAtMs && (nowMs - d.createdAtMs) < 180000
            );
            if (recentDup) {
                if (parcelas > 1 && (!recentDup.parcelas || recentDup.parcelas === 1)) {
                    recentDup.parcelas = parcelas;
                    recentDup.valorParcela = valorParcela;
                    recentDup.tipo = 'Parcelado';
                }
                return { mode: 'duplicado_ignorado', summary };
            }
        }

        const defaultRateio = tx.rateio || this.getRateioPadraoOrigem(origemId);
        if (!Array.isArray(this.data.webhookNotificacoes)) this.data.webhookNotificacoes = [];

        const pushNotificacao = (mode, txId) => {
            const existsNotif = inboxId && this.data.webhookNotificacoes.some(n => n.inboxId === inboxId);
            if (existsNotif) return;
            this.data.webhookNotificacoes.unshift({
                id: 'whn_' + Date.now() + Math.random().toString(36).slice(2, 6),
                inboxId: inboxId || null,
                txId: txId || null,
                mode,
                origemNaoIdentificada,
                entryType,
                paymentChannel,
                descricao,
                valorTotal,
                valorParcela,
                parcelas,
                categoria,
                data,
                origemId,
                bankHint: tx.bankHint || '',
                cardLabel: tx.cardLabel || '',
                rawText: tx.rawText || '',
                validada: false,
                createdAt: new Date().toISOString()
            });
            if (this.data.webhookNotificacoes.length > 100) {
                this.data.webhookNotificacoes = this.data.webhookNotificacoes.slice(0, 100);
            }
        };

        if (this.data.config.webhookModo === 'revisar' || origemNaoIdentificada) {
            if (!Array.isArray(this.data.webhookPendentes)) this.data.webhookPendentes = [];
            const exists = inboxId && this.data.webhookPendentes.some(p => p.inboxId === inboxId);
            let pendingId = null;
            if (!exists) {
                pendingId = 'wh_' + Date.now() + Math.random().toString(36).slice(2, 6);
                this.data.webhookPendentes.unshift({
                    id: pendingId,
                    inboxId: inboxId || null,
                    entryType,
                    paymentChannel,
                    descricao,
                    valorTotal,
                    valorParcela,
                    parcelas,
                    categoria,
                    data,
                    origemId,
                    origemNaoIdentificada,
                    bankHint: tx.bankHint || '',
                    cardLabel: tx.cardLabel || '',
                    rawText: tx.rawText || '',
                    rateio: defaultRateio
                });
            }
            pushNotificacao('revisar', pendingId);
            return { mode: 'revisar', summary };
        }

        // Modo direto: grava imediatamente em Receitas ou Despesas
        const createdTxId = this._commitWebhookItem({
            entryType,
            paymentChannel,
            descricao,
            valorTotal,
            valorParcela,
            parcelas,
            categoria,
            data,
            origemId,
            rateio: defaultRateio
        });
        pushNotificacao('direto', createdTxId);

        return { mode: 'direto', summary };
    }

    _commitWebhookItem(item) {
        if (item.data && item.data.length >= 7) {
            this.data.config.mesAtual = item.data.slice(0, 7);
        }
        const resolvedRateio = item.rateio || this.getRateioPadraoOrigem(item.origemId);
        if (item.data && item.data.length >= 7) {
            this._ensurePessoasFromRateio(item.data.slice(0, 7), resolvedRateio);
        }
        if (item.entryType === 'receita') {
            const newId = 'rec_' + Date.now() + Math.random().toString(36).slice(2, 6);
            this.data.receitas.unshift({
                id: newId,
                desc: item.descricao,
                valor: item.valorTotal,
                data: item.data,
                contaId: item.origemId,
                fixo: false,
                cat: item.categoria || 'Reembolso/Outros',
                origem: 'iphone'
            });
            return newId;
        } else {
            const newId = 'desp_' + Date.now() + Math.random().toString(36).slice(2, 6);
            this.data.despesas.unshift({
                id: newId,
                desc: item.descricao,
                valorTotal: item.valorTotal,
                valorParcela: item.valorParcela,
                parcelas: item.parcelas,
                tipo: item.parcelas > 1 ? 'Parcelado' : 'A vista',
                data: item.data,
                cartaoId: item.origemId,
                cat: item.categoria || 'Outros',
                natureza: 'variavel',
                rateio: resolvedRateio,
                quitada: false,
                mesQuitacao: null,
                valoresMensais: {},
                origem: 'iphone',
                createdAtMs: Date.now()
            });
            return newId;
        }
    }

    aprovarWebhookPendente(id, overrides = {}) {
        if (!Array.isArray(this.data.webhookPendentes)) return;
        const idx = this.data.webhookPendentes.findIndex(p => p.id === id);
        if (idx === -1) return;
        const item = { ...this.data.webhookPendentes[idx], ...overrides };
        const createdTxId = this._commitWebhookItem(item);
        this.data.webhookPendentes.splice(idx, 1);
        if (Array.isArray(this.data.webhookNotificacoes)) {
            const notif = this.data.webhookNotificacoes.find(n => n.txId === id || (item.inboxId && n.inboxId === item.inboxId));
            if (notif) {
                notif.validada = true;
                notif.mode = 'aprovado';
                notif.txId = createdTxId;
            }
        }
        this.save();
    }

    aprovarTodosWebhookPendentes() {
        if (!Array.isArray(this.data.webhookPendentes) || this.data.webhookPendentes.length === 0) return;
        this.batch(() => {
            this.data.webhookPendentes.forEach(item => {
                const createdTxId = this._commitWebhookItem(item);
                if (Array.isArray(this.data.webhookNotificacoes)) {
                    const notif = this.data.webhookNotificacoes.find(n => n.txId === item.id || (item.inboxId && n.inboxId === item.inboxId));
                    if (notif) {
                        notif.validada = true;
                        notif.mode = 'aprovado';
                        notif.txId = createdTxId;
                    }
                }
            });
            this.data.webhookPendentes = [];
        });
    }

    descartarWebhookPendente(id) {
        if (!Array.isArray(this.data.webhookPendentes)) return;
        const item = this.data.webhookPendentes.find(p => p.id === id);
        this.data.webhookPendentes = this.data.webhookPendentes.filter(p => p.id !== id);
        if (Array.isArray(this.data.webhookNotificacoes)) {
            const notif = this.data.webhookNotificacoes.find(n => n.txId === id || (item?.inboxId && n.inboxId === item.inboxId));
            if (notif) {
                notif.validada = true;
                notif.mode = 'descartado';
            }
        }
        this.save();
    }

    validarWebhookNotificacao(id) {
        if (!Array.isArray(this.data.webhookNotificacoes)) return;
        const notif = this.data.webhookNotificacoes.find(n => n.id === id);
        if (notif) {
            notif.validada = true;
            this.save();
        }
    }

    validarTodasWebhookNotificacoes() {
        if (!Array.isArray(this.data.webhookNotificacoes)) return;
        this.data.webhookNotificacoes.forEach(n => {
            if (n.mode !== 'revisar') n.validada = true;
        });
        this.save();
    }

    limparWebhookNotificacoesValidadas() {
        if (!Array.isArray(this.data.webhookNotificacoes)) return;
        this.data.webhookNotificacoes = this.data.webhookNotificacoes.filter(n => !n.validada);
        this.save();
    }

    removerWebhookNotificacao(id, excluirLancamento = false) {
        if (!Array.isArray(this.data.webhookNotificacoes)) return;
        const notif = this.data.webhookNotificacoes.find(n => n.id === id);
        if (!notif) return;
        if (excluirLancamento && notif.mode !== 'revisar') {
            if (notif.entryType === 'receita') {
                const beforeLen = this.data.receitas.length;
                if (notif.txId) {
                    this.data.receitas = this.data.receitas.filter(r => r.id !== notif.txId);
                }
                if (this.data.receitas.length === beforeLen) {
                    const idx = this.data.receitas.findIndex(r =>
                        r.origem === 'iphone' &&
                        r.data === notif.data &&
                        Math.abs((parseFloat(r.valor) || 0) - (parseFloat(notif.valorTotal) || 0)) < 0.01
                    );
                    if (idx !== -1) this.data.receitas.splice(idx, 1);
                }
            } else {
                const beforeLen = this.data.despesas.length;
                if (notif.txId) {
                    this.data.despesas = this.data.despesas.filter(d => d.id !== notif.txId);
                }
                if (this.data.despesas.length === beforeLen) {
                    const idx = this.data.despesas.findIndex(d =>
                        d.origem === 'iphone' &&
                        d.data === notif.data &&
                        Math.abs((parseFloat(d.valorTotal) || 0) - (parseFloat(notif.valorTotal) || 0)) < 0.01 &&
                        (!notif.descricao || d.desc === notif.descricao)
                    );
                    if (idx !== -1) this.data.despesas.splice(idx, 1);
                }
            }
        }
        if (notif.mode === 'revisar' && notif.txId && Array.isArray(this.data.webhookPendentes)) {
            this.data.webhookPendentes = this.data.webhookPendentes.filter(p => p.id !== notif.txId);
        }
        this.data.webhookNotificacoes = this.data.webhookNotificacoes.filter(n => n.id !== id);
        this.save();
    }

    associarOrigemWebhookNotificacao(notifId, selectedOrigemId) {
        if (!selectedOrigemId || !Array.isArray(this.data.webhookNotificacoes)) return;
        const notif = this.data.webhookNotificacoes.find(n => n.id === notifId);
        if (!notif) return;
        const resolvedRateio = this.getRateioPadraoOrigem(selectedOrigemId);

        if (notif.mode === 'revisar' && notif.txId) {
            notif.origemId = selectedOrigemId;
            notif.origemNaoIdentificada = false;
            this.aprovarWebhookPendente(notif.txId, {
                origemId: selectedOrigemId,
                rateio: resolvedRateio
            });
            return;
        }

        if (notif.txId) {
            if (notif.entryType === 'receita') {
                const rec = this.data.receitas.find(r => r.id === notif.txId);
                if (rec) rec.contaId = selectedOrigemId;
            } else {
                const desp = this.data.despesas.find(d => d.id === notif.txId);
                if (desp) {
                    desp.cartaoId = selectedOrigemId;
                    desp.rateio = resolvedRateio;
                }
            }
        }
        notif.origemId = selectedOrigemId;
        notif.origemNaoIdentificada = false;
        notif.validada = true;
        this.save();
    }

    limparWebhookRecusadas() {
        this.data.webhookRecusadas = [];
        this.save();
    }

    regenerateWebhookToken() {
        this.data.config.webhookToken = generateWebhookToken();
        this.save();
        this.flushCloud();
        return this.data.config.webhookToken;
    }

    /** Executa `fn` agrupando todas as chamadas a save() em uma só gravação/renderização. */
    batch(fn) {
        this._batching = true;
        try { fn(); } finally {
            this._batching = false;
            this.save();
        }
    }

    save() {
        if (this._batching) return;
        try {
            // Backup local (imediato — nunca bloqueia o uso do sistema)
            localStorage.setItem(STORAGE_KEY, JSON.stringify(this.data));
            if (this.userId) localStorage.setItem(OWNER_KEY, this.userId);
        } catch (e) {
            console.error('Erro ao salvar backup local:', e);
        }
        // Nuvem (sincroniza apenas se a conexão/permissão da nuvem estiver ativa)
        if (this.userId && db && this.cloudReady) {
            this._cloudDirty = true;
            clearTimeout(this._cloudTimer);
            this._cloudTimer = setTimeout(() => this.flushCloud(), CLOUD_SAVE_DELAY_MS);
        }
        this.notifyListeners();
    }

    flushCloud() {
        clearTimeout(this._cloudTimer);
        if (!this._cloudDirty || !this.userId || !db || !this.cloudReady) return;
        this._cloudDirty = false;
        let payload;
        try {
            payload = stripUndefined(this.data);
            const size = new Blob([JSON.stringify(payload)]).size;
            if (size > MAX_DOC_BYTES) {
                this.notice(`Atenção: seus dados têm ${(size / 1024).toFixed(0)} KB e estão perto do limite de 1 MB do Firestore. Exporte um backup e arquive registros antigos.`, 'warn');
            }
        } catch (e) {
            console.error('Erro ao preparar dados para nuvem:', e);
            return;
        }
        setDoc(doc(db, 'users', this.userId), payload).catch(e => {
            if (e && e.code === 'permission-denied') {
                this.cloudReady = false;
                console.warn('Firestore sem permissão de escrita. Mantendo salvamento local.');
                return;
            }
            this._cloudDirty = true;
            console.warn('Falha ao sincronizar com a nuvem:', e.code || e.message);
        });
    }

    /** Limpa o backup local (usado no logout para não vazar dados entre usuários do mesmo navegador). */
    clearLocalBackup() {
        this.flushCloud();
        localStorage.removeItem(STORAGE_KEY);
        localStorage.removeItem(OWNER_KEY);
    }

    subscribe(callback) {
        this.listeners.push(callback);
    }

    notifyListeners() {
        this.listeners.forEach(cb => cb(this.data));
    }

    /**
     * Métodos de Manipulação de Pessoas (Divisão de Custos)
     */
    addPessoa(mes, nome) {
        if (!this.data.pessoasPorMes) this.data.pessoasPorMes = {};
        if (!this.data.pessoasPorMes[mes]) this.data.pessoasPorMes[mes] = [];
        if (!this.data.pessoasPorMes[mes].includes(nome)) {
            this.data.pessoasPorMes[mes].push(nome);
            this.save();
        }
    }

    removePessoa(mes, nome) {
        if (!this.data.pessoasPorMes || !this.data.pessoasPorMes[mes]) return;
        this.data.pessoasPorMes[mes] = this.data.pessoasPorMes[mes].filter(n => n !== nome);
        this.save();
    }

    getPessoas(mes) {
        if (!this.data.pessoasPorMes) return [];
        return this.data.pessoasPorMes[mes] || [];
    }

    /**
     * Métodos de Manipulação de Contas Correntes / Carteiras
     */
    addConta(conta) {
        const newId = 'conta_' + Date.now() + Math.random().toString(36).substr(2, 4);
        this.data.contas.push({
            id: newId,
            nome: conta.nome,
            banco: conta.banco || 'Geral',
            saldoInicial: parseFloat(conta.saldoInicial) || 0,
            cor: conta.cor || 'blue'
        });
        this.save();
        return newId;
    }

    updateConta(id, updatedFields) {
        const idx = this.data.contas.findIndex(c => c.id === id);
        if (idx !== -1) {
            this.data.contas[idx] = { ...this.data.contas[idx], ...updatedFields };
            this.save();
        }
    }

    /** Quantos registros dependem desta conta/cartão (impede exclusão que deixaria registros órfãos). */
    contarVinculos(id) {
        return {
            despesas: this.data.despesas.filter(d => d.cartaoId === id).length,
            receitas: this.data.receitas.filter(r => r.contaId === id).length
        };
    }

    deleteConta(id) {
        const v = this.contarVinculos(id);
        if (v.despesas + v.receitas > 0) return { ok: false, vinculos: v };
        this.data.contas = this.data.contas.filter(c => c.id !== id);
        this.save();
        return { ok: true };
    }

    /**
     * Métodos de Manipulação de Receitas / Entradas
     */
    addReceita(receita) {
        const newId = 'rec_' + Date.now() + Math.random().toString(36).substr(2, 4);
        const nova = {
            id: newId,
            desc: receita.desc,
            data: receita.data,
            contaId: receita.contaId,
            cat: receita.cat || 'Salário',
            valor: parseFloat(receita.valor) || 0,
            fixo: receita.fixo === true || receita.fixo === 'true'
        };
        if (receita.beneficio === true || receita.beneficio === false) nova.beneficio = receita.beneficio;
        this.data.receitas.push(nova);
        this.save();
        return newId;
    }

    updateReceita(id, updatedFields) {
        const idx = this.data.receitas.findIndex(r => r.id === id);
        if (idx !== -1) {
            this.data.receitas[idx] = { ...this.data.receitas[idx], ...updatedFields };
            this.save();
        }
    }

    deleteReceita(id) {
        this.data.receitas = this.data.receitas.filter(r => r.id !== id);
        this.save();
    }

    /**
     * Métodos de Manipulação de Cartões
     */
    addCartao(cartao) {
        const newId = 'card_' + Date.now() + Math.random().toString(36).substr(2, 4);
        this.data.cartoes.push({ ...cartao, id: newId });
        this.save();
        return newId;
    }

    updateCartao(id, updatedFields) {
        const idx = this.data.cartoes.findIndex(c => c.id === id);
        if (idx !== -1) {
            this.data.cartoes[idx] = { ...this.data.cartoes[idx], ...updatedFields };
            this.save();
        }
    }

    deleteCartao(id) {
        const v = this.contarVinculos(id);
        if (v.despesas > 0) return { ok: false, vinculos: v };
        this.data.cartoes = this.data.cartoes.filter(c => c.id !== id);
        this.save();
        return { ok: true };
    }

    /**
     * Métodos de Manipulação de Compras e Despesas
     */
    addCompra(compra) {
        const newId = 'desp_' + Date.now() + Math.random().toString(36).substr(2, 4);
        const valorTotal = parseFloat(compra.valorTotal) || 0;
        const parcelas = parseInt(compra.parcelas) || 1;
        const valorParcela = compra.tipo === 'Parcelado' ? (valorTotal / parcelas) : valorTotal;
        const rateio = compra.rateio || this.getRateioPadraoOrigem(compra.cartaoId);
        if (compra.data && compra.data.length >= 7) {
            this._ensurePessoasFromRateio(compra.data.slice(0, 7), rateio);
        }

        this.data.despesas.push({
            id: newId,
            desc: compra.desc,
            data: compra.data,
            cartaoId: compra.cartaoId, // Pode ser ID de um cartão ou ID de uma conta corrente/carteira
            cat: compra.cat || 'Outros',
            tipo: compra.tipo || 'A vista',
            natureza: compra.natureza || 'Variável', // Fixo vs Variável
            rateio, // Divisão de custos em %
            parcelas: parcelas,
            valorTotal: valorTotal,
            valorParcela: valorParcela,
            quitada: false,
            mesQuitacao: null
        });
        this.save();
        return newId;
    }


    updateCompraValorMensal(id, mes, novoValor) {
        const idx = this.data.despesas.findIndex(d => d.id === id);
        if (idx !== -1) {
            if (!this.data.despesas[idx].valoresMensais) {
                this.data.despesas[idx].valoresMensais = {};
            }
            this.data.despesas[idx].valoresMensais[mes] = novoValor;
            this.save();
        }
    }

    updateCompra(id, updatedFields) {
        const idx = this.data.despesas.findIndex(d => d.id === id);
        if (idx !== -1) {
            const d = { ...this.data.despesas[idx], ...updatedFields };
            if (updatedFields.valorTotal !== undefined || updatedFields.parcelas !== undefined || updatedFields.tipo !== undefined) {
                const total = parseFloat(d.valorTotal) || 0;
                const parc = parseInt(d.parcelas) || 1;
                d.valorParcela = d.tipo === 'Parcelado' ? (total / parc) : total;
            }
            this.data.despesas[idx] = d;
            this.save();
        }
    }

    deleteCompra(id) {
        this.data.despesas = this.data.despesas.filter(d => d.id !== id);
        this.save();
    }

    quitarCompraParcelada(id, mesAtual) {
        const idx = this.data.despesas.findIndex(d => d.id === id);
        if (idx !== -1) {
            this.data.despesas[idx].quitada = true;
            this.data.despesas[idx].mesQuitacao = mesAtual;
            this.save();
        }
    }

    desquitarCompraParcelada(id) {
        const idx = this.data.despesas.findIndex(d => d.id === id);
        if (idx !== -1) {
            this.data.despesas[idx].quitada = false;
            this.data.despesas[idx].mesQuitacao = null;
            this.save();
        }
    }

    /**
     * Encerra uma despesa fixa recorrente: ela deixa de aparecer a partir do mês `aPartirDe`,
     * preservando todo o histórico dos meses anteriores.
     */
    encerrarRecorrencia(id, aPartirDe) {
        const idx = this.data.despesas.findIndex(d => d.id === id);
        if (idx !== -1) {
            this.data.despesas[idx].dataFim = offsetMonth(aPartirDe, -1);
            this.save();
        }
    }

    reativarRecorrencia(id) {
        const idx = this.data.despesas.findIndex(d => d.id === id);
        if (idx !== -1) {
            delete this.data.despesas[idx].dataFim;
            this.save();
        }
    }

    /**
     * Métodos de Manipulação de Investimentos
     */
    addInvestimento(inv) {
        const newId = 'inv_' + Date.now() + Math.random().toString(36).substr(2, 4);
        const taxa = parseFloat(inv.taxa);
        this.data.investimentos.push({
            id: newId,
            nome: inv.nome,
            tipo: inv.tipo || 'Renda Fixa',
            data: inv.data,
            valor: parseFloat(inv.valor) || 0,
            taxa: Number.isFinite(taxa) ? taxa : 0.85 // 0% é um valor válido
        });
        this.save();
        return newId;
    }

    updateInvestimento(id, updatedFields) {
        const idx = this.data.investimentos.findIndex(i => i.id === id);
        if (idx !== -1) {
            this.data.investimentos[idx] = { ...this.data.investimentos[idx], ...updatedFields };
            this.save();
        }
    }

    deleteInvestimento(id) {
        this.data.investimentos = this.data.investimentos.filter(i => i.id !== id);
        this.save();
    }

    /**
     * Métodos de Manipulação de VA/VR
     */
    updateBeneficiosConfig(newConfig) {
        this.data.beneficios = { ...this.data.beneficios, ...newConfig };
        this.save();
    }

    addVaVrGasto(gasto) {
        const newId = 'vavr_' + Date.now() + Math.random().toString(36).substr(2, 4);
        this.data.vavrGastos.push({
            id: newId,
            desc: gasto.desc,
            beneficio: gasto.beneficio || 'VR',
            data: gasto.data,
            valor: parseFloat(gasto.valor) || 0,
            cat: gasto.cat || 'Alimentação'
        });
        this.save();
        return newId;
    }

    deleteVaVrGasto(id) {
        this.data.vavrGastos = this.data.vavrGastos.filter(v => v.id !== id);
        this.save();
    }

    updateConfig(key, value) {
        this.data.config[key] = value;
        this.save();
    }

    /** Atualiza várias chaves de config com uma única gravação. */
    updateConfigBatch(values) {
        Object.assign(this.data.config, values);
        this.save();
    }

    exportJSON() {
        downloadBlob(JSON.stringify(this.data, null, 2), 'application/json', `backup_nexus_finance_${new Date().toISOString().slice(0, 10)}.json`);
    }

    importJSON(jsonString) {
        try {
            const parsed = JSON.parse(jsonString);
            if (parsed && (Array.isArray(parsed.cartoes) || Array.isArray(parsed.despesas) || Array.isArray(parsed.contas))) {
                this.data = normalizeData(parsed);
                this.save();
                return true;
            }
        } catch (e) {
            console.error('Erro ao importar JSON:', e);
        }
        return false;
    }

    exportCSV() {
        const header = ['ID', 'Data', 'Descrição', 'Cartão/Conta', 'Categoria', 'Tipo', 'Natureza', 'Parcelas', 'Valor Total', 'Valor Parcela', 'Status Quitação'];
        const lines = [header.map(csvField).join(';')];

        this.data.despesas.forEach(d => {
            const cartaoNome = this.data.cartoes.find(c => c.id === d.cartaoId)?.nome || this.data.contas.find(c => c.id === d.cartaoId)?.nome || 'Conta Geral';
            const status = d.quitada ? `Quitada em ${d.mesQuitacao}` : 'Normal';
            const fmt = (n) => (Number(n) || 0).toFixed(2).replace('.', ','); // decimal pt-BR p/ Excel
            lines.push([
                d.id, d.data, d.desc, cartaoNome, d.cat, d.tipo, d.natureza || 'variavel',
                d.parcelas, fmt(d.valorTotal), fmt(d.valorParcela), status
            ].map(csvField).join(';'));
        });

        // BOM UTF-8 para o Excel reconhecer acentos
        downloadBlob('\uFEFF' + lines.join('\r\n'), 'text/csv;charset=utf-8', `relatorio_despesas_${new Date().toISOString().slice(0, 10)}.csv`);
    }

    resetAllData() {
        this.data = makeDefaultState();
        this.save();
    }

    /**
     * Carregar Dados de Demonstração Completo (V2 com Contas, Receitas e Fixo/Variável)
     */
    loadDemoData() {
        const curMonth = localMonth(); // ex: 2026-07
        const prevMonth = this.getOffsetMonth(curMonth, -1);

        const idItau = 'conta_itau';
        const idNubankConta = 'conta_nubank';
        const idXPConta = 'conta_xp';
        
        const idNubankCard = 'card_nubank_black';
        const idXPCard = 'card_xp_infinite';
        const idItauCard = 'card_itau_personnalite';

        this.data = normalizeData({
            config: {
                mesAtual: curMonth,
                simTaxa: 0.88,
                simTaxaTipo: 'am',
                simAporte: 2500.00
            },
            contas: [
                { id: idItau, nome: 'Itaú Personnalité Corrente', banco: 'Itaú Personnalité', saldoInicial: 14500.00, cor: 'blue' },
                { id: idNubankConta, nome: 'Nubank Conta / Pix', banco: 'Nubank', saldoInicial: 6200.00, cor: 'purple' },
                { id: idXPConta, nome: 'XP Conta Digital / Investimentos', banco: 'XP Investimentos', saldoInicial: 18000.00, cor: 'black' },
                { id: 'conta_carteira', nome: 'Carteira Física / Dinheiro em Espécie', banco: 'Dinheiro', saldoInicial: 450.00, cor: 'emerald' }
            ],
            receitas: [
                { id: 'rec_1', desc: 'Salário Líquido Mensal (Empresa Principal)', data: `${curMonth}-01`, contaId: idItau, cat: 'Salário', valor: 18500.00, fixo: true },
                { id: 'rec_2', desc: 'Consultoria de TI & Freelance Exterior', data: `${curMonth}-05`, contaId: idNubankConta, cat: 'Serviços/Freelance', valor: 4500.00, fixo: false },
                { id: 'rec_3', desc: 'Rendimentos e Dividendos de FIIs (MXRF11/HGLG11)', data: `${curMonth}-14`, contaId: idXPConta, cat: 'Dividendos/Rendimentos', valor: 680.00, fixo: false },
                { id: 'rec_4', desc: 'Reembolso de Despesas de Viagem e KM', data: `${curMonth}-08`, contaId: idItau, cat: 'Reembolso/Outros', valor: 1250.00, fixo: false },
                { id: 'rec_5', desc: 'Salário Líquido Mensal (Mês Anterior)', data: `${prevMonth}-01`, contaId: idItau, cat: 'Salário', valor: 18500.00, fixo: true }
            ],
            cartoes: [
                { id: idNubankCard, nome: 'Nubank Black Infinite', limite: 18000.00, cor: 'purple', diaFechamento: 5, diaVencimento: 12 },
                { id: idXPCard, nome: 'XP Visa Infinite', limite: 25000.00, cor: 'black', diaFechamento: 15, diaVencimento: 22 },
                { id: idItauCard, nome: 'Itaú Personnalité Mastercard', limite: 15000.00, cor: 'blue', diaFechamento: 25, diaVencimento: 2 }
            ],
            despesas: [
                // GASTOS FIXOS (Internet, Aluguel, Plano de Saúde, Seguro, Assinaturas)
                { id: 'desp_1', desc: 'Aluguel e Condomínio do Apartamento', data: `${curMonth}-05`, cartaoId: idItau, cat: 'Moradia', tipo: 'A vista', natureza: 'Fixo', parcelas: 1, valorTotal: 4200.00, valorParcela: 4200.00, quitada: false },
                { id: 'desp_2', desc: 'Plano de Saúde SulAmérica Familiar', data: `${curMonth}-01`, cartaoId: idItau, cat: 'Saúde', tipo: 'A vista', natureza: 'Fixo', parcelas: 1, valorTotal: 1450.00, valorParcela: 1450.00, quitada: false },
                { id: 'desp_3', desc: 'Internet Fibra Ótica 500 Mbps (Claro)', data: `${curMonth}-10`, cartaoId: idNubankConta, cat: 'Moradia', tipo: 'A vista', natureza: 'Fixo', parcelas: 1, valorTotal: 169.90, valorParcela: 169.90, quitada: false },
                { id: 'desp_4', desc: 'Seguro do Carro (Porto Seguro)', data: `${curMonth}-05`, cartaoId: idNubankCard, cat: 'Transporte', tipo: 'Parcelado', natureza: 'Fixo', parcelas: 12, valorTotal: 3600.00, valorParcela: 300.00, quitada: false },
                { id: 'desp_5', desc: 'Assinaturas Streaming (Netflix, Spotify, Prime)', data: `${curMonth}-02`, cartaoId: idNubankCard, cat: 'Lazer', tipo: 'A vista', natureza: 'Fixo', parcelas: 1, valorTotal: 145.00, valorParcela: 145.00, quitada: false },
                { id: 'desp_6', desc: 'Curso de Inglês Business / MBA', data: `${curMonth}-08`, cartaoId: idItauCard, cat: 'Educação', tipo: 'Parcelado', natureza: 'Fixo', parcelas: 10, valorTotal: 6500.00, valorParcela: 650.00, quitada: false },

                // GASTOS VARIÁVEIS (Supermercado, Lazer, Eletrônicos, Viagem)
                { id: 'desp_7', desc: 'Supermercado Pão de Açúcar (Compras Mês)', data: `${curMonth}-03`, cartaoId: idNubankCard, cat: 'Alimentação', tipo: 'A vista', natureza: 'Variável', parcelas: 1, valorTotal: 850.00, valorParcela: 850.00, quitada: false },
                { id: 'desp_8', desc: 'MacBook Pro M3 Max (Apple Store)', data: `${prevMonth}-15`, cartaoId: idXPCard, cat: 'Educação', tipo: 'Parcelado', natureza: 'Variável', parcelas: 10, valorTotal: 16500.00, valorParcela: 1650.00, quitada: false },
                { id: 'desp_9', desc: 'Viagem de Férias (Passagens e Hotel)', data: `${prevMonth}-20`, cartaoId: idItauCard, cat: 'Lazer', tipo: 'Parcelado', natureza: 'Variável', parcelas: 6, valorTotal: 4800.00, valorParcela: 800.00, quitada: false },
                { id: 'desp_10', desc: 'Jantar com Amigos no Outback', data: `${curMonth}-07`, cartaoId: idNubankCard, cat: 'Lazer', tipo: 'A vista', natureza: 'Variável', parcelas: 1, valorTotal: 320.00, valorParcela: 320.00, quitada: false },
                { id: 'desp_11', desc: 'Smart TV OLED 65" (Quitada na 3ª Parcela)', data: `${this.getOffsetMonth(curMonth, -2)}-10`, cartaoId: idNubankCard, cat: 'Lazer', tipo: 'Parcelado', natureza: 'Variável', parcelas: 10, valorTotal: 7500.00, valorParcela: 750.00, quitada: true, mesQuitacao: curMonth }
            ],
            investimentos: [
                { id: 'inv_1', nome: 'Tesouro Selic 2029 (Reserva)', tipo: 'Reserva de Emergência', data: `${prevMonth}-01`, valor: 35000.00, taxa: 0.88 },
                { id: 'inv_2', nome: 'CDB Banco Master 125% CDI', tipo: 'Renda Fixa (CDB/Tesouro/LCI)', data: `${prevMonth}-15`, valor: 45000.00, taxa: 1.05 },
                { id: 'inv_3', nome: 'Fundo Imobiliário MXRF11 & HGLG11', tipo: 'Fundo Imobiliário (FII)', data: `${curMonth}-05`, valor: 28500.00, taxa: 0.82 },
                { id: 'inv_4', nome: 'Carteira de Ações (WEGE3, VALE3, ITUB4)', tipo: 'Ações / Renda Variável', data: `${curMonth}-10`, valor: 32000.00, taxa: 1.10 }
            ],
            beneficios: {
                vaCarga: 950.00,
                vrCarga: 1250.00,
                diasUteis: 22,
                diasPassados: 12
            },
            vavrGastos: [
                { id: 'vavr_1', desc: 'Supermercado Carrefour', beneficio: 'VA', data: `${curMonth}-02`, valor: 345.80, cat: 'Alimentação / Supermercado' },
                { id: 'vavr_2', desc: 'Açougue e Hortifruti', beneficio: 'VA', data: `${curMonth}-08`, valor: 180.50, cat: 'Açougue / Hortifruti' },
                { id: 'vavr_3', desc: 'Almoço Outback Steakhouse', beneficio: 'VR', data: `${curMonth}-03`, valor: 88.90, cat: 'Restaurante / Almoço' },
                { id: 'vavr_4', desc: 'Restaurante Porção a Quilo', beneficio: 'VR', data: `${curMonth}-05`, valor: 46.50, cat: 'Restaurante / Almoço' },
                { id: 'vavr_5', desc: 'Padaria & Café da Tarde', beneficio: 'VR', data: `${curMonth}-09`, valor: 32.00, cat: 'Lanche / Café' },
                { id: 'vavr_6', desc: 'Restaurante Italiano (Almoço de Negócios)', beneficio: 'VR', data: `${curMonth}-11`, valor: 115.00, cat: 'Restaurante / Almoço' }
            ]
        });
        this.save();
    }

    getOffsetMonth(baseMonthStr, offset) {
        return offsetMonth(baseMonthStr, offset);
    }

    /**
     * Importação em massa de transações (CSV).
     * - `tx.amount` é o valor da PARCELA/lançamento no extrato.
     * - Parcelado: `tx.installment` = total de parcelas, `tx.currentInstallment` = parcela atual do extrato.
     *   A data da compra é recuada (parcela atual - 1) meses para que a parcela caia no mês correto.
     */
    addTransactionsFromImport(transactions) {
        this.batch(() => this._importarTransacoes(transactions));
    }

    _importarTransacoes(transactions) {
        transactions.forEach(tx => {
            if (tx.action === 'ignore') return;

            const isReceita = tx.type === 'credito';
            
            if (tx.action === 'replace' && tx.conflictId) {
                if (isReceita) this.data.receitas = this.data.receitas.filter(r => r.id !== tx.conflictId);
                else this.data.despesas = this.data.despesas.filter(d => d.id !== tx.conflictId);
            }
            
            if (isReceita) {
                this.addReceita({
                    desc: tx.description,
                    data: tx.date,
                    contaId: tx.accountId,
                    cat: tx.category || 'Outros',
                    fixo: false, // Default to variable income
                    valor: tx.amount
                });
            } else {
                const totalParcelas = Math.max(1, parseInt(tx.installment) || 1);
                const parcelaAtual = Math.min(totalParcelas, Math.max(1, parseInt(tx.currentInstallment) || 1));
                const tipo = totalParcelas > 1 ? 'Parcelado' : 'A vista';
                const valorParcela = Math.abs(tx.amount);
                this.addCompra({
                    desc: tx.description,
                    data: tipo === 'Parcelado' ? shiftDateMonths(tx.date, -(parcelaAtual - 1)) : tx.date,
                    cartaoId: tx.accountId,
                    cat: tx.category || 'Outros',
                    natureza: tx.natureza || 'Variável',
                    tipo: tipo,
                    rateio: tx.rateio || { 'meu': 100 },
                    parcelas: totalParcelas,
                    valorTotal: valorParcela * totalParcelas // addCompra divide pelo nº de parcelas
                });
            }
        });
    }
}

export const state = new StateManager();
