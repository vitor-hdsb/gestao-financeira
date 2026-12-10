/**
 * NEXUS FINANCE | MAIN APPLICATION ORCHESTRATOR (app.js) - V3 PRO 360°
 * Controlador central que interliga Estado, Cálculos, Interface, Eventos, Modais
 * e o novo Módulo Executivo de Previsibilidade Futura & Simulação Orçamentária.
 */

import {
    createIcons,
    Compass,
    LayoutDashboard,
    ShoppingCart,
    TrendingUp,
    CalendarClock,
    Calendar,
    FileUp,
    Zap,
    Settings,
    Download,
    Upload,
    FileDown,
    LogOut,
    Trash,
    Trash2,
    ShoppingBag,
    Wallet,
    PieChart,
    Users,
    Plus,
    Utensils,
    Search,
    ArrowRightCircle,
    X,
    UserPlus,
    Percent,
    Edit2,
    CreditCard,
    Landmark,
    CheckCircle,
    Clock,
    Repeat,
    Sliders,
    AlertTriangle,
    Info,
    Check,
    Smartphone,
    Bell
} from 'lucide';
import { state } from './state.js';
import { calcEngine, valorMeu } from './calculations.js';
import { tableRenderer } from './components/tables.js';
import { chartRenderer } from './components/charts.js';
import { importCsv } from './importCsv.js';
import { parseBankNotification } from './notificationParser.js';
import { aiAdvisor, DEFAULT_CATEGORY_BUDGETS } from './aiAdvisor.js';
import { auth, db, doc, setDoc, signInWithEmailAndPassword, onAuthStateChanged, signOut } from './firebase.js';
import { escapeHtml, localISODate, toNumber, stripUndefined } from './utils.js';

const APP_ICONS = {
    Compass,
    LayoutDashboard,
    ShoppingCart,
    TrendingUp,
    CalendarClock,
    Calendar,
    FileUp,
    Zap,
    Settings,
    Download,
    Upload,
    FileDown,
    LogOut,
    Trash,
    Trash2,
    ShoppingBag,
    Wallet,
    PieChart,
    Users,
    Plus,
    Utensils,
    Search,
    ArrowRightCircle,
    X,
    UserPlus,
    Percent,
    Edit2,
    CreditCard,
    Landmark,
    CheckCircle,
    Clock,
    Repeat,
    Sliders,
    AlertTriangle,
    Info,
    Check,
    Smartphone,
    Bell
};

// Disponibiliza o lucide empacotado globalmente para todos os componentes renderizarem ícones sem depender de CDN
if (typeof window !== 'undefined') {
    window.lucide = { createIcons: () => createIcons({ icons: APP_ICONS }) };
}

class NexusApp {
    constructor() {
        this._initialized = false;
        this.setupNoticeBanner();
        this.setupAuth();
        this.registerServiceWorker();
        if (window.lucide) window.lucide.createIcons();
    }

    registerServiceWorker() {
        if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
            window.addEventListener('load', () => {
                navigator.serviceWorker.register('/sw.js').catch(() => {});
            });
        }
    }

    setupNoticeBanner() {
        state.onNotice = (msg, type = 'error') => {
            let banner = document.getElementById('cloud-notice-banner');
            if (!banner) {
                banner = document.createElement('div');
                banner.id = 'cloud-notice-banner';
                banner.style.cssText = 'position:fixed; bottom:20px; right:20px; max-width:420px; padding:12px 16px; border-radius:10px; z-index:10000; font-size:13px; box-shadow:0 8px 24px rgba(0,0,0,0.45); display:flex; align-items:center; gap:10px;';
                document.body.appendChild(banner);
            }
            const isErr = type === 'error';
            const isInfo = type === 'info';
            banner.style.background = isErr ? '#dc2626' : (isInfo ? '#0891b2' : '#d97706');
            banner.style.color = '#ffffff';
            banner.textContent = msg;
            banner.style.display = 'flex';
            clearTimeout(this._noticeTimer);
            this._noticeTimer = setTimeout(() => { banner.style.display = 'none'; }, 9000);
        };
    }

    setupAuth() {
        const overlay = document.getElementById('auth-overlay');
        const emailInput = document.getElementById('auth-email');
        const passInput = document.getElementById('auth-password');
        const btnLogin = document.getElementById('auth-login-btn');
        const errorDiv = document.getElementById('auth-error');

        if (!auth) {
            // Se o Firebase não estiver configurado nas chaves, inicializa local pra não quebrar
            if (overlay) overlay.style.display = 'none';
            this.init();
            return;
        }

        onAuthStateChanged(auth, async (user) => {
            if (user) {
                if (overlay) overlay.style.display = 'none';
                await state.init(user.uid); // Baixa os dados do usuário da nuvem
                this.init(); // Inicializa o app normal (protegido contra chamada repetida)
            } else {
                if (overlay) overlay.style.display = 'flex';
            }
        });

        btnLogin?.addEventListener('click', () => {
            const email = emailInput.value;
            const pass = passInput.value;
            if (!email || !pass) return;
            
            btnLogin.innerText = "Carregando...";
            signInWithEmailAndPassword(auth, email, pass)
                .catch(err => {
                    errorDiv.style.display = 'block';
                    errorDiv.innerText = "Erro: " + err.code + " - " + err.message;
                    console.error(err);
                    btnLogin.innerText = "Entrar / Cadastrar";
                });
        });

        document.getElementById('auth-recover-btn')?.addEventListener('click', () => {
            const email = emailInput.value;
            const pass = passInput.value;
            if (!email || !pass) {
                alert("Digite seu email e senha primeiro para forçar a migração.");
                return;
            }
            const localData = localStorage.getItem('NEXUS_FINANCE_DATA_V1');
            if (!localData || localData.length < 50) {
                alert("Não encontrei dados salvos no navegador deste computador. Tem certeza que usava por aqui?");
                return;
            }
            if (confirm("Isso vai SUBSTITUIR os dados da nuvem pelos dados salvos no SEU computador agora. Tem certeza?")) {
                document.getElementById('auth-recover-btn').innerText = "Migrando...";
                signInWithEmailAndPassword(auth, email, pass).then((cred) => {
                    const normalized = stripUndefined(state.normalizeData(JSON.parse(localData)));
                    setDoc(doc(db, 'users', cred.user.uid), normalized).then(() => {
                        localStorage.setItem('NEXUS_FINANCE_OWNER', cred.user.uid);
                        alert("Migração concluída! O Vercel agora tem seus dados.");
                        window.location.reload();
                    });
                }).catch(err => alert("Erro ao fazer login: " + err.message));
            }
        });

        document.getElementById('btn-logout')?.addEventListener('click', (e) => {
            e.preventDefault();
            state.clearLocalBackup(); // Impede vazamento de dados para outro usuário no mesmo navegador
            signOut(auth).then(() => { window.location.reload(); });
        });
    }

    init() {
        if (this._initialized) {
            this.populateMonthSelector();
            this.populateModalSelects();
            this.updateDashboard(state.data);
            return;
        }
        this._initialized = true;

        this.setupEventListeners();
        this.populateMonthSelector();
        this.populateModalSelects();
        window.__currentRateio = { 'meu': 100 };
        
        this.updateDashboard(state.data);

        state.subscribe((data) => {
            this.populateMonthSelector();
            this.updateDashboard(data);
            this.populateModalSelects();
        });

        if (window.lucide) window.lucide.createIcons();
    }

    setupEventListeners() {
        // Navegação de Abas (Desktop + Bottom Bar Mobile)
        document.querySelectorAll('.tab-btn').forEach(btn => {
            btn.addEventListener('click', (e) => {
                const targetTab = e.currentTarget.getAttribute('data-tab');
                this.switchTab(targetTab);
            });
        });

        // Botão flutuante de lançamento rápido no mobile
        document.getElementById('mobile-quick-add-btn')?.addEventListener('click', () => {
            const activePane = document.querySelector('.tab-pane.active');
            if (activePane?.id === 'tab-receitas') {
                this.openModal('modal-receita');
            } else {
                window.__currentRateio = { 'meu': 100 };
                this.updateRateioBadge('modal-compra-rateio-badge', window.__currentRateio);
                this.openModal('modal-compra');
            }
        });

        // Seletor Global de Mês
        const monthSelect = document.getElementById('global-month-select');
        if (monthSelect) {
            monthSelect.addEventListener('change', (e) => {
                state.updateConfig('mesAtual', e.target.value);
            });
        }

        // Botão Demonstração
        const btnDemo = document.getElementById('btn-demo-data');
        if (btnDemo) {
            btnDemo.addEventListener('click', () => {
                if (confirm('Deseja carregar o cenário financeiro completo de demonstração? Isso substituirá os dados atuais.')) {
                    state.loadDemoData();
                    this.switchTab('dashboard');
                }
            });
        }

        // Backup e Relatórios
        document.getElementById('export-json')?.addEventListener('click', (e) => { e.preventDefault(); state.exportJSON(); });
        document.getElementById('export-csv')?.addEventListener('click', (e) => { e.preventDefault(); state.exportCSV(); });
        document.getElementById('reset-data')?.addEventListener('click', (e) => {
            e.preventDefault();
            if (confirm('Atenção: Tem certeza que deseja limpar TODOS os dados do sistema?')) {
                state.resetAllData();
            }
        });

        // Importação JSON
        const fileInput = document.getElementById('file-import-input');
        document.getElementById('import-json')?.addEventListener('click', (e) => { e.preventDefault(); fileInput?.click(); });
        if (fileInput) {
            fileInput.addEventListener('change', (e) => {
                const file = e.target.files[0];
                if (!file) return;
                const reader = new FileReader();
                reader.onload = (event) => {
                    if (state.importJSON(event.target.result)) alert('Backup importado com sucesso!');
                    else alert('Erro ao importar arquivo. Verifique o formato JSON.');
                };
                reader.readAsText(file);
            });
        }

        // CSV Import UI Event Listeners
        const csvFileInput = document.getElementById('file-import-csv');
        // Modal Import CSV
        document.getElementById('import-csv')?.addEventListener('click', (e) => {
            e.preventDefault();
            const fileInput = document.getElementById('file-import-csv');
            if (fileInput) fileInput.value = ''; // Reset to allow same file selection
            const previewDiv = document.getElementById('csv-preview');
            if (previewDiv) previewDiv.textContent = 'Carregue um arquivo para visualizar...';
            this.openModal('modal-import-csv');
        });
        if (csvFileInput) {
            csvFileInput.addEventListener('change', async (e) => {
                const file = e.target.files[0];
                const previewDiv = document.getElementById('csv-preview');
                if (!file) {
                    previewDiv.textContent = 'Nenhum arquivo selecionado.';
                    return;
                }
                
                let logs = "Iniciando leitura de: " + file.name + "\n";
                previewDiv.textContent = logs;
                
                try {
                    logs += "Chamando importCsv()\n";
                    previewDiv.textContent = logs;
                    
                    const transactions = await importCsv(file, {});
                    
                    logs += "importCsv() retornou " + transactions.length + " transações.\n";
                    previewDiv.textContent = logs;
                    
                    const previewRows = transactions.slice(0, 5).map(t => `${t.date} | ${t.description} | R$ ${t.rawAmount}`).join('\n');
                    previewDiv.textContent = logs + "\n--- PRÉVIA ---\n" + (previewRows || 'Nenhuma transação extraída.');
                    window.__parsedCsvTransactions = transactions;
                } catch (error) {
                    console.error("Erro na importação:", error);
                    previewDiv.textContent = logs + "\nERRO FATAL: " + (error.message || error);
                }
            });
        }
        // Confirm CSV import
        document.getElementById('csv-confirm-btn')?.addEventListener('click', async () => {
            const typeSelect = document.getElementById('csv-type-select');
            const periodInput = document.getElementById('csv-period-input');
            const contaSelect = document.getElementById('csv-conta-select');
            const accountOrigin = typeSelect?.value || 'corrente';
            const period = periodInput?.value;
            const accountId = contaSelect?.value;
            const transactions = window.__parsedCsvTransactions || [];
            const normDesc = (s) => String(s || '').trim().toLowerCase().replace(/\s+/g, ' ');
            
            const enriched = transactions.map((t, idx) => {
                let type = 'debito'; // despesa
                
                if (accountOrigin === 'cartao') {
                    // Para Cartão de Crédito, valores positivos no CSV = Gastos (debito), negativos = Estornos (credito)
                    type = t.rawAmount >= 0 ? 'debito' : 'credito';
                } else {
                    // Para Conta Corrente, valores negativos = Gastos (debito), positivos = Ganhos (credito)
                    type = t.rawAmount < 0 ? 'debito' : 'credito';
                }
                
                const absAmount = Math.abs(t.rawAmount);
                const isReceita = type === 'credito';
                const tDescNorm = normDesc(t.description);
                const exists = isReceita ? 
                    state.data.receitas.find(r =>
                        r.data === t.date &&
                        Math.abs(r.valor - absAmount) < 0.01 &&
                        (!accountId || r.contaId === accountId) &&
                        normDesc(r.desc) === tDescNorm
                    ) :
                    state.data.despesas.find(d =>
                        d.data === t.date &&
                        (Math.abs(d.valorTotal - absAmount) < 0.01 || Math.abs((d.valorParcela || d.valorTotal) - absAmount) < 0.01) &&
                        (!accountId || d.cartaoId === accountId) &&
                        normDesc(d.desc) === tDescNorm
                    );

                return {
                    ...t,
                    idx,
                    amount: absAmount,
                    type,
                    period,
                    accountId,
                    natureza: type === 'debito' ? 'Variável' : null,
                    dono: 'meu',
                    rateio: { 'meu': 100 },
                    conflictId: exists ? exists.id : null,
                    conflictDesc: exists ? exists.desc : null,
                    action: exists ? 'ignore' : 'new'
                };
            });
            
            window.__tempEnrichedCsv = enriched;
            this.closeModal('modal-import-csv');
            this.openModal('modal-import-review');
            this.renderImportReviewTable();
        });


        document.getElementById('btn-save-rateio')?.addEventListener('click', () => {
            this.saveRateioFromModal();
        });

        document.getElementById('btn-add-pessoa-rateio')?.addEventListener('click', () => {
            const input = document.getElementById('new-pessoa-rateio-input');
            const nome = input?.value.trim();
            if (nome) {
                // Salvar inputs atuais ANTES de acionar a recarga do estado
                const tempRateio = {};
                const pessoas = ['meu', ...state.getPessoas(state.data.config.mesAtual)];
                pessoas.forEach((p, i) => {
                    const el = document.getElementById(`rateio-input-${i}`);
                    if (el) tempRateio[p] = parseFloat(el.value) || 0;
                });
                
                state.addPessoa(state.data.config.mesAtual, nome);
                input.value = '';
                
                window.__tempRateioInputs = tempRateio;
                window.__tempRateioTargetIdx = this.rateioTargetIdx;
                
                // Forçar o re-render do modal logo após o state notify
                setTimeout(() => {
                    this.openRateioModal('TEMP_REFRESH');
                }, 10);
            }
        });
        document.querySelector('[onclick="app.openModal(\'modal-compra\')"]')?.addEventListener('click', () => {
            window.__currentRateio = { 'meu': 100 };
            this.updateRateioBadge('modal-compra-rateio-badge', window.__currentRateio);
        });

        document.getElementById('btn-add-pessoa')?.addEventListener('click', () => {
            const input = document.getElementById('new-pessoa-input');
            const nome = input?.value.trim();
            if (nome) {
                state.addPessoa(state.data.config.mesAtual, nome);
                input.value = '';
                this.renderImportReviewTable();
                this.populateModalSelects();
            }
        });

        document.getElementById('btn-confirm-review')?.addEventListener('click', () => {
            const enriched = window.__tempEnrichedCsv || [];
            state.addTransactionsFromImport(enriched); // batch() dispara save() único e atualiza tudo via listener
            this.closeModal('modal-import-review');
        });

        // Filtros da Aba de Despesas
        document.getElementById('filter-search')?.addEventListener('input', () => this.updateDespesasTableOnly());
        document.getElementById('filter-cartao')?.addEventListener('change', () => this.updateDespesasTableOnly());
        document.getElementById('filter-categoria')?.addEventListener('change', () => this.updateDespesasTableOnly());
        document.getElementById('filter-natureza')?.addEventListener('change', () => this.updateDespesasTableOnly());

        // Filtro da Aba de Receitas
        document.getElementById('filter-receita-conta')?.addEventListener('change', () => this.updateReceitasTableOnly());

        // Simulador de Investimentos
        const simTaxa = document.getElementById('sim-taxa');
        const simTaxaTipo = document.getElementById('sim-taxa-tipo');
        const simAporte = document.getElementById('sim-aporte');

        const handleSimChange = () => {
            let taxa = toNumber(simTaxa?.value, 0);
            const tipo = simTaxaTipo?.value || 'am';
            if (tipo === 'aa') taxa = (Math.pow(1 + (taxa / 100), 1 / 12) - 1) * 100;
            state.updateConfigBatch({
                simTaxa: taxa,
                simTaxaTipo: tipo,
                simAporte: toNumber(simAporte?.value, 0)
            });
        };

        simTaxa?.addEventListener('input', handleSimChange);
        simTaxaTipo?.addEventListener('change', handleSimChange);
        simAporte?.addEventListener('input', handleSimChange);

        // Parâmetros de Dias Úteis VA/VR
        document.getElementById('config-dias-uteis')?.addEventListener('change', (e) => state.updateBeneficiosConfig({ diasUteis: parseInt(e.target.value) || 22 }));
        document.getElementById('config-dias-passados')?.addEventListener('change', (e) => state.updateBeneficiosConfig({ diasPassados: parseInt(e.target.value) || 0 }));

        // ======================================================================
        // EVENTOS DO SIMULADOR DE PREVISIBILIDADE FUTURA (V3 PRO)
        // ======================================================================
        const prevInputs = ['sim-prev-desc', 'sim-prev-valor', 'sim-prev-meses', 'sim-prev-tipo', 'sim-prev-var'];
        prevInputs.forEach(id => {
            document.getElementById(id)?.addEventListener('input', () => this.updatePrevisibilidade());
            document.getElementById(id)?.addEventListener('change', () => this.updatePrevisibilidade());
        });


        // Botão de Efetivar Simulação em Nova Compra Real
        document.getElementById('btn-efetivar-sim')?.addEventListener('click', () => {
            const desc = document.getElementById('sim-prev-desc')?.value || 'Nova Compra Simulada';
            const valor = parseFloat(document.getElementById('sim-prev-valor')?.value) || 0;
            const meses = parseInt(document.getElementById('sim-prev-meses')?.value) || 1;
            const tipo = document.getElementById('sim-prev-tipo')?.value || 'despesa';

            if (tipo === 'receita') {
                this.openModal('modal-receita');
                setTimeout(() => {
                    document.getElementById('modal-rec-desc').value = desc;
                    document.getElementById('modal-rec-valor').value = (valor * meses).toFixed(2);
                }, 100);
            } else {
                this.openModal('modal-compra');
                setTimeout(() => {
                    document.getElementById('modal-compra-desc').value = desc;
                    document.getElementById('modal-compra-valor').value = (valor * meses).toFixed(2);
                    if (meses > 1) {
                        document.getElementById('modal-compra-tipo').value = 'Parcelado';
                        document.getElementById('modal-compra-parcelas').value = meses;
                        this.toggleParcelasModal();
                    } else {
                        document.getElementById('modal-compra-tipo').value = 'A vista';
                        this.toggleParcelasModal();
                    }
                }, 100);
            }
        });
    }

    setCsvItemAction(idx, action) {
        const item = (window.__tempEnrichedCsv || []).find(x => x.idx === idx);
        if (item) item.action = action;
    }

    renderImportReviewTable() {
        const tbody = document.getElementById('tbody-import-review');
        if (!tbody) return;
        const items = window.__tempEnrichedCsv || [];
        
        tbody.innerHTML = items.map(item => {
            if (!item.rateio) item.rateio = state.getRateioPadraoOrigem(item.accountId);
            const disabled = item.type === 'credito' ? 'disabled' : '';
            
            const parts = [];
            for (const d in item.rateio) {
                const name = d === 'meu' ? 'Meu' : d;
                parts.push(`${item.rateio[d]}% ${name}`);
            }
            const rateioStr = escapeHtml(parts.join(' | '));
            const parcBadge = (item.installment && item.installment > 1)
                ? ` <span class="badge badge-warning" style="font-size:10px;">${item.currentInstallment || 1}/${item.installment}x</span>`
                : '';

            let actionHtml = `<span class="badge badge-success" style="font-size:11px;"><i data-lucide="check"></i> Nova</span>`;
            if (item.conflictId) {
                actionHtml = `
                    <div style="display:flex; flex-direction:column; gap:4px;">
                        <span class="amber-text" style="font-size:11px; font-weight:600;"><i data-lucide="alert-triangle"></i> Duplicada: ${escapeHtml(item.conflictDesc)}</span>
                        <select class="form-select-sm" onchange="app.setCsvItemAction(${item.idx}, this.value)" style="width:100%; font-size:11px; padding:2px;">
                            <option value="ignore" ${item.action === 'ignore' ? 'selected' : ''}>Ignorar CSV (Manter Manual)</option>
                            <option value="replace" ${item.action === 'replace' ? 'selected' : ''}>Substituir pelo CSV</option>
                            <option value="new" ${item.action === 'new' ? 'selected' : ''}>Manter Ambas (Nova)</option>
                        </select>
                    </div>
                `;
            }

            return `
                <tr>
                    <td data-label="Data">${escapeHtml(item.date)}</td>
                    <td data-label="Descrição">${escapeHtml(item.description)}${parcBadge}</td>
                    <td data-label="Valor" class="${item.type === 'credito' ? 'text-success' : 'rose-text'}">
                        ${item.type === 'credito' ? '+' : '-'} R$ ${item.amount.toFixed(2).replace('.', ',')}
                    </td>
                    <td data-label="Ação / Status">${actionHtml}</td>
                    <td data-label="Dono (Rateio)">
                        <div style="display:flex; flex-direction:column; gap:5px; align-items:flex-end;">
                            <button type="button" class="btn btn-outline btn-sm" onclick="app.openRateioModal(${item.idx})" ${disabled}><i data-lucide="percent"></i> Configurar</button>
                            <span id="csv-rateio-badge-${item.idx}" class="badge badge-info" style="font-size: 11px;">${rateioStr}</span>
                        </div>
                    </td>
                    <td data-label="Remover" style="text-align:center; vertical-align:middle;">
                        <button type="button" class="btn btn-outline btn-sm rose-text" onclick="app.removeCsvItem(${item.idx})" title="Excluir Transação">
                            <i data-lucide="trash-2"></i>
                        </button>
                    </td>
                </tr>
            `;
        }).join('');
        if (window.lucide) window.lucide.createIcons();
    }

    removeCsvItem(idx) {
        if (!window.__tempEnrichedCsv) return;
        window.__tempEnrichedCsv = window.__tempEnrichedCsv.filter(item => item.idx !== idx);
        this.renderImportReviewTable();
    }

    switchTab(tabId) {
        document.querySelectorAll('.tab-btn').forEach(btn => {
            if (btn.getAttribute('data-tab') === tabId) btn.classList.add('active');
            else btn.classList.remove('active');
        });

        document.querySelectorAll('.tab-pane').forEach(pane => {
            if (pane.id === `tab-${tabId}`) pane.classList.add('active');
            else pane.classList.remove('active');
        });

        if (typeof window !== 'undefined' && window.innerWidth <= 768) {
            window.scrollTo({ top: 0, behavior: 'smooth' });
        }

        setTimeout(() => {
            chartRenderer.updateAllCharts(state.data);
            if (tabId === 'previsibilidade') this.updatePrevisibilidade();
        }, 50);
    }

    populateMonthSelector() {
        const monthSelect = document.getElementById('global-month-select');
        if (!monthSelect) return;
        const curMonth = state.data.config.mesAtual;
        const lista = calcEngine.getMesesLista(curMonth);
        monthSelect.innerHTML = lista.map(m => {
            const nome = calcEngine.formatMesNome(m);
            const sel = m === curMonth ? 'selected' : '';
            return `<option value="${m}" ${sel}>${nome}</option>`;
        }).join('');
    }

    populateModalSelects() {
        const selCompra = document.getElementById('modal-compra-cartao');
        const selFilter = document.getElementById('filter-cartao');
        let optsCompra = '<optgroup label="Contas Correntes & Carteiras">';
        state.data.contas.forEach(c => optsCompra += `<option value="${escapeHtml(c.id)}">🏛️ ${escapeHtml(c.banco)} - ${escapeHtml(c.nome)}</option>`);
        optsCompra += '</optgroup><optgroup label="Cartões de Crédito">';
        state.data.cartoes.forEach(c => optsCompra += `<option value="${escapeHtml(c.id)}">💳 ${escapeHtml(c.nome)}</option>`);
        optsCompra += '</optgroup>';

        if (selCompra) selCompra.innerHTML = optsCompra;
        if (selFilter) {
            const curVal = selFilter.value;
            selFilter.innerHTML = `<option value="ALL">Todos os Cartões/Contas</option>` + optsCompra;
            if (curVal) selFilter.value = curVal;
        }

        const selCsvConta = document.getElementById('csv-conta-select');
        if (selCsvConta) selCsvConta.innerHTML = optsCompra;


        const selRecModal = document.getElementById('modal-rec-conta');
        const selRecFilter = document.getElementById('filter-receita-conta');
        const optsContasOnly = state.data.contas.map(c => `<option value="${escapeHtml(c.id)}">🏛️ ${escapeHtml(c.banco)} - ${escapeHtml(c.nome)}</option>`).join('');

        if (selRecModal) selRecModal.innerHTML = optsContasOnly;
        if (selRecFilter) {
            const curValRec = selRecFilter.value;
            selRecFilter.innerHTML = `<option value="ALL">Todas as Contas / Destinos</option>` + optsContasOnly;
            if (curValRec) selRecFilter.value = curValRec;
        }
    }


    openRateioModal(idxOrId = null) {
        this.rateioTargetIdx = idxOrId;
        let rateioObj = { 'meu': 100 };
        
        if (idxOrId === null) {
            rateioObj = window.__currentRateio || { 'meu': 100 };
        } else if (typeof idxOrId === 'string' && idxOrId.startsWith('desp_')) {
            const desp = state.data.despesas.find(d => d.id === idxOrId);
            if (desp) rateioObj = desp.rateio || (desp.dono ? { [desp.dono]: 100 } : { 'meu': 100 });
        } else if (idxOrId === 'TEMP_REFRESH') {
            rateioObj = window.__tempRateioInputs || { 'meu': 100 };
            this.rateioTargetIdx = window.__tempRateioTargetIdx;
        } else {
            const csvItem = (window.__tempEnrichedCsv || []).find(x => x.idx === idxOrId);
            rateioObj = csvItem?.rateio || { 'meu': 100 };
        }

        const container = document.getElementById('rateio-container');
        const pessoas = ['meu', ...state.getPessoas(state.data.config.mesAtual)];
        
        // Assegura que todas as pessoas do mês estão no formulário, mesmo com 0%
        let html = '';
        pessoas.forEach((p, i) => {
            const pct = rateioObj[p] || 0;
            const nameLabel = p === 'meu' ? 'Meu (Padrão)' : p;
            html += `
                <div style="display:flex; justify-content:space-between; align-items:center;">
                    <span style="font-size: 1.1rem; font-weight: 500;">${escapeHtml(nameLabel)}</span>
                    <div style="display:flex; align-items:center; gap:5px;">
                        <input type="number" id="rateio-input-${i}" class="form-input" style="width:90px; text-align:right;" min="0" max="100" value="${pct}">
                        <span>%</span>
                    </div>
                </div>
            `;
        });
        
        container.innerHTML = html;
        this.openModal('modal-rateio');
    }

    saveRateioFromModal() {
        const pessoas = ['meu', ...state.getPessoas(state.data.config.mesAtual)];
        const newRateio = {};
        let total = 0;

        pessoas.forEach((p, i) => {
            const el = document.getElementById(`rateio-input-${i}`);
            if (el) {
                const val = parseFloat(el.value) || 0;
                if (val > 0) {
                    newRateio[p] = val;
                    total += val;
                }
            }
        });

        if (Math.abs(total - 100) > 0.01) {
            alert('A soma das porcentagens deve ser exatamente 100%!');
            return;
        }

        if (this.rateioTargetIdx === null) {
            window.__currentRateio = newRateio;
            this.updateRateioBadge('modal-compra-rateio-badge', newRateio);
        } else if (typeof this.rateioTargetIdx === 'string' && this.rateioTargetIdx.startsWith('desp_')) {
            state.updateCompra(this.rateioTargetIdx, { rateio: newRateio });
        } else {
            const csvItem = (window.__tempEnrichedCsv || []).find(x => x.idx === this.rateioTargetIdx);
            if (csvItem) csvItem.rateio = newRateio;
            this.updateRateioBadge(`csv-rateio-badge-${this.rateioTargetIdx}`, newRateio);
        }
        
        this.closeModal('modal-rateio');
    }

    updateRateioBadge(badgeId, rateioObj) {
        const badge = document.getElementById(badgeId);
        if (!badge) return;
        
        const parts = [];
        for (const d in rateioObj) {
            const name = d === 'meu' ? 'Meu' : d;
            parts.push(`${rateioObj[d]}% ${name}`);
        }
        badge.textContent = parts.join(' | ');
    }

    updateDashboard(data) {
        const mesAtual = data.config.mesAtual;
        const monthSelect = document.getElementById('global-month-select');
        if (monthSelect && monthSelect.value !== mesAtual) monthSelect.value = mesAtual;

        this.populateCategorias();
        this.updateIphoneSyncBadge(data);
        this.updateNotificacoesBadge(data);
        this.renderAiDashboardInsights(data);

        const despRes = calcEngine.filtrarDespesas(data.despesas, mesAtual, 'ALL', 'ALL', 'ALL');
        const recRes = calcEngine.filtrarReceitas(data.receitas, mesAtual, 'ALL');
        const contasRes = calcEngine.calcContasSaldos(data.contas, data.receitas, data.despesas, mesAtual, data.cartoes);
        const invRes = calcEngine.calcInvestimentos(data.investimentos, data.config);
        const vavrRes = calcEngine.calcVaVr(data.beneficios, data.vavrGastos, mesAtual);
        const fixoVarRes = calcEngine.calcFixoVsVariavel(data.despesas, mesAtual);

        document.getElementById('kpi-ganhos').textContent = tableRenderer.formatCurrency(recRes.totalReceitas);
        document.getElementById('kpi-ganhos-sub').textContent = `${recRes.itens.length} entrada${recRes.itens.length !== 1 ? 's' : ''} no mês`;

        document.getElementById('kpi-gastos').textContent = tableRenderer.formatCurrency(despRes.totalGeral);
        document.getElementById('kpi-gastos-sub').textContent = `Faturas + saídas a vista`;

        const gastosPorCartao = {};
        despRes.itens.forEach(d => {
            const rateio = d.rateio || (d.dono ? { [d.dono]: 100 } : { 'meu': 100 });
            const valMeu = d.incidencia.valor * ((rateio['meu'] || 0) / 100);
            if (valMeu > 0) {
                if (!gastosPorCartao[d.cartaoId]) gastosPorCartao[d.cartaoId] = 0;
                gastosPorCartao[d.cartaoId] += valMeu;
            }
        });

        let detalhesGastosHtml = '';
        for (const cid in gastosPorCartao) {
            const val = gastosPorCartao[cid];
            let nomeCartao = 'Desconhecido';
            let tipoCartao = '';
            const cConta = data.contas.find(c => c.id === cid);
            if (cConta) {
                nomeCartao = cConta.nome;
                tipoCartao = 'Conta';
            } else {
                const cCartao = data.cartoes.find(c => c.id === cid);
                if (cCartao) {
                    nomeCartao = cCartao.nome;
                    tipoCartao = 'Crédito';
                }
            }
            
            detalhesGastosHtml += `
                <div style="display: flex; justify-content: space-between; font-size: 13px; margin-top: 3px;">
                    <span class="text-secondary" style="flex: 1; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; margin-right: 8px;">${escapeHtml(nomeCartao)} ${tipoCartao ? `(${tipoCartao})` : ''}</span>
                    <strong class="rose-text">${tableRenderer.formatCurrency(val)}</strong>
                </div>
            `;
        }
        const elGastosDet = document.getElementById('kpi-gastos-detalhes');
        if (elGastosDet) elGastosDet.innerHTML = detalhesGastosHtml;

        // Mesma base de cálculo nos dois números: KPI = dinheiro nas contas; texto = líquido após faturas de cartão.
        document.getElementById('kpi-contas-saldo').textContent = tableRenderer.formatCurrency(contasRes.somaSaldosContas);
        document.getElementById('total-contas-saldo-top').textContent = `Líquido após faturas de cartão: ${tableRenderer.formatCurrency(contasRes.saldoTotalAcumulado)}`;

        let aReceber = 0;
        const detalhesRateio = {};
        const santanderCardIds = new Set(
            (data.cartoes || [])
                .filter(c => /santander/i.test(c.nome || '') || /8431/.test(c.apelidos || ''))
                .map(c => c.id)
        );
        const getOrigemLabel = (origemId) => {
            const cCartao = (data.cartoes || []).find(c => c.id === origemId);
            if (cCartao) return `${cCartao.nome} - Crédito`;
            const cConta = (data.contas || []).find(c => c.id === origemId);
            if (cConta) return `${cConta.nome} - Conta`;
            return 'Outros';
        };

        despRes.itens.forEach(d => {
            const rateio = d.rateio || (d.dono ? { [d.dono]: 100 } : { 'meu': 100 });
            const isSantanderCard = santanderCardIds.has(d.cartaoId);
            const origemKey = d.cartaoId || '_outros';
            for (const rDono in rateio) {
                if (rDono !== 'meu') {
                    const pct = rateio[rDono];
                    const valDue = d.incidencia.valor * (pct / 100);
                    if (valDue > 0) {
                        if (!detalhesRateio[rDono]) detalhesRateio[rDono] = {};
                        if (!detalhesRateio[rDono][origemKey]) {
                            detalhesRateio[rDono][origemKey] = {
                                label: getOrigemLabel(d.cartaoId),
                                isSantander: isSantanderCard,
                                faturaSantander: 0,
                                items: []
                            };
                        }
                        if (isSantanderCard) {
                            detalhesRateio[rDono][origemKey].faturaSantander += valDue;
                        } else {
                            detalhesRateio[rDono][origemKey].items.push({ desc: d.desc, val: valDue });
                        }
                        aReceber += valDue;
                    }
                }
            }
        });

        let rateiosHtml = '';
        for (const dono in detalhesRateio) {
            const grupos = Object.values(detalhesRateio[dono]);
            const totalDono = grupos.reduce((sum, g) => {
                if (g.isSantander) return sum + g.faturaSantander;
                return sum + g.items.reduce((s, item) => s + item.val, 0);
            }, 0);

            const gruposHtml = grupos.map(grupo => {
                const listaItens = grupo.isSantander
                    ? [{ desc: 'Fatura Santander', val: grupo.faturaSantander }]
                    : grupo.items;
                const itensHtml = listaItens.map(item =>
                    `<div style="display: flex; justify-content: space-between; font-size: 13px; margin-top: 6px; border-bottom: 1px dashed rgba(255,255,255,0.12); padding-bottom: 5px;">
                        <span class="text-secondary" style="flex: 1; max-width: 170px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; margin-right: 12px;" title="${escapeHtml(item.desc)}">${escapeHtml(item.desc)}</span>
                        <span class="text-primary font-semibold">${tableRenderer.formatCurrency(item.val)}</span>
                    </div>`
                ).join('');

                return `<div style="margin-top: 10px;">
                    <div style="font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.5px; color: var(--accent-cyan); margin-bottom: 4px; opacity: 0.9;">${escapeHtml(grupo.label)}</div>
                    ${itensHtml}
                </div>`;
            }).join('');

            rateiosHtml += `<div style="background: rgba(255,255,255,0.05); border: 1px solid rgba(255,255,255,0.12); padding: 14px 18px; border-radius: 12px; min-width: 250px;">
                <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 6px; border-bottom: 1px solid rgba(255,255,255,0.2); padding-bottom: 8px;">
                    <span class="text-secondary font-bold uppercase" style="font-size: 13px; letter-spacing: 0.5px;">${escapeHtml(dono)}</span> 
                    <strong class="text-primary" style="font-size: 16px;">${tableRenderer.formatCurrency(totalDono)}</strong>
                </div>
                ${gruposHtml}
            </div>`;
        }

        const elRateios = document.getElementById('kpi-rateios-terceiros');
        if (elRateios) elRateios.textContent = tableRenderer.formatCurrency(aReceber);
        
        const elRateiosDet = document.getElementById('kpi-rateios-detalhes');
        if (elRateiosDet) elRateiosDet.innerHTML = rateiosHtml;

        document.getElementById('kpi-patrimonio').textContent = tableRenderer.formatCurrency(invRes.totalInvestido);
        document.getElementById('kpi-rendimento-est').textContent = `+ ${tableRenderer.formatCurrency(invRes.rendimentoMensalTotal)} / mês est.`;

        document.getElementById('val-fixo-txt').textContent = tableRenderer.formatCurrency(fixoVarRes.fixo);
        document.getElementById('val-var-txt').textContent = tableRenderer.formatCurrency(fixoVarRes.variavel);
        document.getElementById('pct-fixo-txt').textContent = `${fixoVarRes.pctFixo.toFixed(1)}%`;
        document.getElementById('pct-var-txt').textContent = `${fixoVarRes.pctVariavel.toFixed(1)}%`;

        const barFixo = document.getElementById('bar-fixo');
        const barVar = document.getElementById('bar-variavel');
        if (barFixo && barVar) {
            barFixo.style.width = `${fixoVarRes.pctFixo}%`;
            barVar.style.width = `${fixoVarRes.pctVariavel}%`;
        }

        tableRenderer.renderContasGrid(contasRes.contasDetalhes, 'contas-container');
        this.updateReceitasTableOnly();

        const faturasPorCartao = {};
        data.cartoes.forEach(card => {
            faturasPorCartao[card.id] = calcEngine.filtrarDespesas(data.despesas, mesAtual, card.id, 'ALL', 'ALL');
        });
        tableRenderer.renderCreditCards(data.cartoes, 'cards-container', null, faturasPorCartao);
        
        this.updateDespesasTableOnly();
        tableRenderer.renderInvestimentosTable(data.investimentos, 'tbody-investimentos', 'tfoot-total-investido', 'tfoot-total-rendimento', 'count-investimentos', data.config.simTaxa);
        tableRenderer.renderVaVrTable(vavrRes.vavrGastos, 'tbody-vavr', 'tfoot-total-vavr', 'count-vavr');

        const elSimPatrimonio = document.getElementById('sim-patrimonio-atual');
        if (elSimPatrimonio) elSimPatrimonio.textContent = tableRenderer.formatCurrency(invRes.totalInvestido);
        
        const elSimRend = document.getElementById('sim-rendimento-gerado');
        if (elSimRend) elSimRend.textContent = `${tableRenderer.formatCurrency(invRes.rendimentoMensalTotal)} / mês (${invRes.taxaMediaPonderada.toFixed(2)}% a.m.)`;
        
        const elSimProj = document.getElementById('sim-projecao-12m');
        if (elSimProj) elSimProj.textContent = tableRenderer.formatCurrency(invRes.projecao12m);

        // Sincroniza inputs do simulador e de benefícios com o estado (sem atrapalhar digitação ativa)
        const elSimTaxa = document.getElementById('sim-taxa');
        const elSimTipo = document.getElementById('sim-taxa-tipo');
        const elSimAporte = document.getElementById('sim-aporte');
        if (elSimTipo && document.activeElement !== elSimTipo) {
            elSimTipo.value = data.config.simTaxaTipo || 'am';
        }
        if (elSimTaxa && document.activeElement !== elSimTaxa) {
            const taxaMes = toNumber(data.config.simTaxa, 0.85);
            const exibida = (data.config.simTaxaTipo === 'aa')
                ? ((Math.pow(1 + taxaMes / 100, 12) - 1) * 100)
                : taxaMes;
            elSimTaxa.value = Number(exibida.toFixed(4));
        }
        if (elSimAporte && document.activeElement !== elSimAporte) {
            elSimAporte.value = toNumber(data.config.simAporte, 1500);
        }
        const elDiasUteis = document.getElementById('config-dias-uteis');
        const elDiasPassados = document.getElementById('config-dias-passados');
        if (elDiasUteis && document.activeElement !== elDiasUteis) elDiasUteis.value = data.beneficios.diasUteis ?? 22;
        if (elDiasPassados && document.activeElement !== elDiasPassados) elDiasPassados.value = data.beneficios.diasPassados ?? 10;

        document.getElementById('va-carga').textContent = tableRenderer.formatCurrency(data.beneficios.vaCarga);
        document.getElementById('va-gasto').textContent = tableRenderer.formatCurrency(vavrRes.gastoVA);
        document.getElementById('va-saldo').textContent = tableRenderer.formatCurrency(vavrRes.saldoVA);
        document.getElementById('va-pct').textContent = `${vavrRes.pctVA.toFixed(0)}% utilizado`;
        document.getElementById('va-rec-diario').textContent = `Sugerido: ${tableRenderer.formatCurrency(vavrRes.recDiarioVA)} / dia`;
        document.getElementById('va-progress').style.width = `${vavrRes.pctVA}%`;

        document.getElementById('vr-carga').textContent = tableRenderer.formatCurrency(data.beneficios.vrCarga);
        document.getElementById('vr-gasto').textContent = tableRenderer.formatCurrency(vavrRes.gastoVR);
        document.getElementById('vr-saldo').textContent = tableRenderer.formatCurrency(vavrRes.saldoVR);
        document.getElementById('vr-pct').textContent = `${vavrRes.pctVR.toFixed(0)}% utilizado`;
        document.getElementById('vr-rec-diario').textContent = `Sugerido: ${tableRenderer.formatCurrency(vavrRes.recDiarioVR)} / dia útil`;
        document.getElementById('vr-progress').style.width = `${vavrRes.pctVR}%`;

        chartRenderer.updateAllCharts(data);
        this.updatePrevisibilidade();
    }

    /**
     * MÓDULO EXECUTIVO DE PREVISIBILIDADE & SIMULAÇÃO FUTURA (V3)
     */
    updatePrevisibilidade() {
        const simParams = {
            desc: document.getElementById('sim-prev-desc')?.value || 'Nova Compra',
            valor: parseFloat(document.getElementById('sim-prev-valor')?.value) || 200,
            meses: parseInt(document.getElementById('sim-prev-meses')?.value) || 6,
            tipo: document.getElementById('sim-prev-tipo')?.value || 'despesa',
            estVariavel: parseFloat(document.getElementById('sim-prev-var')?.value) || 2500
        };

        const prev = calcEngine.calcPrevisibilidade(state.data, simParams);

        // Atualizar Banner Semáforo
        const banner = document.getElementById('prev-status-banner');
        if (banner) {
            banner.className = `status-banner banner-${prev.semaforo.status.toLowerCase()}`;
            const icon = document.getElementById('prev-banner-icon');
            const title = document.getElementById('prev-banner-title');
            const desc = document.getElementById('prev-banner-desc');
            const badge = document.getElementById('prev-banner-badge');

            if (icon) icon.textContent = prev.semaforo.status === 'SUCCESS' ? '🟢' : (prev.semaforo.status === 'WARNING' ? '🟡' : '🔴');
            if (title) title.textContent = prev.semaforo.titulo;
            if (desc) desc.textContent = prev.semaforo.desc;
            if (badge) badge.textContent = `STATUS: ${prev.semaforo.status === 'SUCCESS' ? 'SAUDÁVEL' : (prev.semaforo.status === 'WARNING' ? 'ATENÇÃO' : 'CRÍTICO')}`;
        }

        // Atualizar Textos de Comparação
        document.getElementById('prev-mes-nome')?.setAttribute('title', prev.nextMonthNome);
        const mesNomeEl = document.getElementById('prev-mes-nome');
        if (mesNomeEl) mesNomeEl.textContent = prev.nextMonthNome;

        const recEl = document.getElementById('prev-rec-val');
        if (recEl) recEl.textContent = tableRenderer.formatCurrency(prev.receitaEsperada);

        const gastosEl = document.getElementById('prev-gastos-val');
        if (gastosEl) {
            let res = `${tableRenderer.formatCurrency(prev.totalGastosBase)} (Fixos: ${tableRenderer.formatCurrency(prev.gastosFixos)} + Parcelas: ${tableRenderer.formatCurrency(prev.parcelasAtivas)} + Var: ${tableRenderer.formatCurrency(prev.variavelEstimado)})`;
            
            // Adiciona quebra por dono
            const donosStr = Object.keys(prev.donosResumo || {})
                .filter(d => prev.donosResumo[d] > 0)
                .map(d => `${escapeHtml(d === 'meu' ? 'Meu' : d)}: ${tableRenderer.formatCurrency(prev.donosResumo[d])}`)
                .join(' | ');
            
            if (donosStr) {
                res += `<div style="font-size:12px; margin-top:5px; padding: 4px 8px; background: rgba(0,0,0,0.2); border-radius:4px; display:inline-block;">Rateio: ${donosStr}</div>`;
            }
            gastosEl.innerHTML = res;
        }

        const sobraBaseEl = document.getElementById('prev-sobra-base');
        if (sobraBaseEl) {
            sobraBaseEl.textContent = tableRenderer.formatCurrency(prev.saldoLivreBase);
            sobraBaseEl.className = prev.saldoLivreBase >= 0 ? 'emerald-text text-xl' : 'rose-text text-xl';
        }

        const sobraSimEl = document.getElementById('prev-sobra-sim');
        if (sobraSimEl) {
            sobraSimEl.textContent = tableRenderer.formatCurrency(prev.saldoLivreSimulado);
            sobraSimEl.className = prev.saldoLivreSimulado >= 0 ? 'violet-text text-2xl font-extrabold' : 'rose-text text-2xl font-extrabold';
        }

        const diffBadge = document.getElementById('prev-diff-badge');
        if (diffBadge) {
            const isPos = prev.diferencaSaldo >= 0;
            diffBadge.textContent = `${isPos ? '+' : '-'} ${tableRenderer.formatCurrency(Math.abs(prev.diferencaSaldo))}`;
            diffBadge.className = `compare-diff ${isPos ? 'diff-pos' : 'diff-neg'}`;
        }

        const descTxt = document.getElementById('prev-desc-txt');
        if (descTxt) {
            const prefix = simParams.tipo === 'despesa' ? 'Com nova parcela/saída de' : 'Com novo ganho de';
            descTxt.textContent = `${prefix} ${tableRenderer.formatCurrency(simParams.valor)} por ${simParams.meses} mes${simParams.meses > 1 ? 'es' : ''}`;
        }

        const pctBaseEl = document.getElementById('prev-pct-base');
        if (pctBaseEl) pctBaseEl.textContent = `${prev.pctComprometidoBase.toFixed(1)}%`;

        const pctSimEl = document.getElementById('prev-pct-sim');
        if (pctSimEl) pctSimEl.textContent = `${prev.pctComprometidoSimulado.toFixed(1)}%`;

        // Renderizar Gráfico Comparativo Mês a Mês
        chartRenderer.renderPrevisibilidade(prev.projecaoChart);
    }

    resetSimuladorPrev() {
        document.getElementById('sim-prev-desc').value = 'Nova Parcela (ex: TV OLED ou Celular)';
        document.getElementById('sim-prev-valor').value = '200.00';
        document.getElementById('sim-prev-meses').value = '6';
        document.getElementById('sim-prev-tipo').value = 'despesa';
        document.getElementById('sim-prev-var').value = '2500.00';
        this.updatePrevisibilidade();
    }


    updateCompraValorMensal(id, mes, value) {
        value = parseFloat(value);
        if (isNaN(value) || value <= 0) { this.updateDespesasTableOnly(); return; }
        state.updateCompraValorMensal(id, mes, value); // save() notifica e redesenha tudo
    }

    updateExpenseField(id, field, value) {
        if (field === 'valorTotal') {
            value = parseFloat(value);
            if (isNaN(value) || value <= 0) { this.updateDespesasTableOnly(); return; } // reverte o campo
        }
        if (field === 'desc') {
            value = String(value).trim();
            if (!value) { this.updateDespesasTableOnly(); return; }
        }
        state.updateCompra(id, { [field]: value });
    }

    toggleNatureza(id) {
        const desp = state.data.despesas.find(d => d.id === id);
        if (!desp) return;
        const ehFixo = desp.natureza === 'Fixo' || desp.natureza === 'fixo_absoluto' || desp.natureza === 'fixo_variavel';
        state.updateCompra(id, { natureza: ehFixo ? 'variavel' : 'fixo_absoluto' });
    }


    promptChangeCarga(tipo) {
        this.editBenefitConfig(tipo);
    }

    promptChangeTipo(id, currentTipo) {
        if (currentTipo === 'A vista') {
            const num = prompt("Mudar para Parcelado. Em quantas parcelas?", "2");
            if (num === null) return;
            const parcelas = parseInt(num);
            if (parcelas > 1 && parcelas <= 72) {
                state.updateCompra(id, { tipo: 'Parcelado', parcelas: parcelas });
            } else {
                alert('Informe um número de parcelas entre 2 e 72.');
            }
        } else {
            if (confirm("Mudar de Parcelado para A vista? (Isso concentrará o valor total neste único mês)")) {
                state.updateCompra(id, { tipo: 'A vista', parcelas: 1 });
            }
        }
    }

    updateDespesasTableOnly() {
        const search = document.getElementById('filter-search')?.value.toLowerCase() || '';
        const cartaoId = document.getElementById('filter-cartao')?.value || 'ALL';
        const categoria = document.getElementById('filter-categoria')?.value || 'ALL';
        const natureza = document.getElementById('filter-natureza')?.value || 'ALL';

        let res = calcEngine.filtrarDespesas(state.data.despesas, state.data.config.mesAtual, cartaoId, categoria, natureza);
        
        if (search) {
            res.itens = res.itens.filter(i => (i.desc || '').toLowerCase().includes(search));
            res.totalGeral = res.itens.reduce((sum, i) => sum + valorMeu(i, i.incidencia.valor), 0);
            res.totalParcelado = res.itens.reduce((sum, i) => sum + (i.tipo === 'Parcelado' && i.parcelas > 1 ? valorMeu(i, i.incidencia.valor) : 0), 0);
        }

        tableRenderer.renderDespesasTable(res, state.data.cartoes, state.data.contas, 'tbody-despesas', 'tfoot-total-compras', 'tfoot-total-parcelas', 'count-despesas', state.data.config.mesAtual);
    }

    updateReceitasTableOnly() {
        const contaId = document.getElementById('filter-receita-conta')?.value || 'ALL';
        const res = calcEngine.filtrarReceitas(state.data.receitas, state.data.config.mesAtual, contaId);
        tableRenderer.renderReceitasTable(res.itens, state.data.contas, 'tbody-receitas', 'tfoot-total-receitas', 'count-receitas');
    }

    openModal(modalId) {
        const modal = document.getElementById(modalId);
        if (modal) {
            modal.style.display = 'flex';
            const curDate = localISODate();
            const inputData = modal.querySelector('input[type="date"]');
            if (inputData && !inputData.value) inputData.value = curDate;
            if (modalId === 'modal-compra') {
                const cartaoSelect = document.getElementById('modal-compra-cartao');
                if (cartaoSelect) {
                    window.__currentRateio = state.getRateioPadraoOrigem(cartaoSelect.value);
                    this.updateRateioBadge('modal-compra-rateio-badge', window.__currentRateio);
                    if (!cartaoSelect._rateioBound) {
                        cartaoSelect._rateioBound = true;
                        cartaoSelect.addEventListener('change', () => {
                            window.__currentRateio = state.getRateioPadraoOrigem(cartaoSelect.value);
                            this.updateRateioBadge('modal-compra-rateio-badge', window.__currentRateio);
                        });
                    }
                }
            }
        }
    }

    closeModal(modalId) {
        if (modalId === 'modal-conta') { document.getElementById('modal-conta-id').value = ''; document.getElementById('modal-conta-nome').value = ''; document.getElementById('modal-conta-banco').value = ''; document.getElementById('modal-conta-saldo').value = ''; }
        if (modalId === 'modal-cartao') { document.getElementById('modal-cartao-id').value = ''; document.getElementById('modal-cartao-nome').value = ''; document.getElementById('modal-cartao-fechamento').value = ''; document.getElementById('modal-cartao-limite').value = ''; document.getElementById('modal-cartao-vencimento').value = ''; }
        const modal = document.getElementById(modalId);
        if (modal) {
            modal.style.display = 'none';
            const form = modal.querySelector('form');
            if (form) form.reset();
        }
    }

    toggleParcelasModal() {
        const tipo = document.getElementById('modal-compra-tipo')?.value;
        const groupParc = document.getElementById('group-parcelas');
        const boxPreview = document.getElementById('preview-parcela-box');
        if (tipo === 'Parcelado') {
            if (groupParc) groupParc.style.display = 'flex';
            if (boxPreview) boxPreview.style.display = 'block';
            this.calcPreviewParcela();
        } else {
            if (groupParc) groupParc.style.display = 'none';
            if (boxPreview) boxPreview.style.display = 'none';
        }
    }

    calcPreviewParcela() {
        const parcelas = parseInt(document.getElementById('modal-compra-parcelas')?.value) || 1;
        const valorTotal = parseFloat(document.getElementById('modal-compra-valor')?.value) || 0;
        const valParc = valorTotal / parcelas;
        const el = document.getElementById('preview-parcela-val');
        if (el) el.textContent = tableRenderer.formatCurrency(valParc);
    }

    saveCompraFromModal() {
        const desc = document.getElementById('modal-compra-desc').value.trim();
        const data = document.getElementById('modal-compra-data').value;
        const cartaoId = document.getElementById('modal-compra-cartao').value;
        const cat = document.getElementById('modal-compra-cat').value;
        const natureza = document.getElementById('modal-compra-natureza').value;
        const tipo = document.getElementById('modal-compra-tipo').value === 'Parcelado' ? 'Parcelado' : 'A vista';
        
        const rateio = window.__currentRateio || { 'meu': 100 };
        const parcelas = parseInt(document.getElementById('modal-compra-parcelas').value) || 1;
        const valorTotal = parseFloat(document.getElementById('modal-compra-valor').value) || 0;

        if (!desc || !data || valorTotal <= 0) {
            alert('Preencha os campos obrigatórios.');
            return;
        }

        state.addCompra({ desc, data, cartaoId, cat, natureza, tipo, rateio, parcelas, valorTotal });
        this.closeModal('modal-compra');
    }

    saveCartaoFromModal() {
        const idInput = document.getElementById('modal-cartao-id').value;
        const nome = document.getElementById('modal-cartao-nome').value.trim();
        const limite = toNumber(document.getElementById('modal-cartao-limite').value, 0);
        const fechamento = toNumber(document.getElementById('modal-cartao-fechamento').value, 5);
        const vencimento = toNumber(document.getElementById('modal-cartao-vencimento').value, 10);
        const cor = document.getElementById('modal-cartao-cor').value;

        if (!nome) {
            alert('Preencha Nome do Cartão.');
            return;
        }
        if (![fechamento, vencimento].every(d => Number.isInteger(d) && d >= 1 && d <= 31)) {
            alert('Fechamento e vencimento devem ser dias entre 1 e 31.');
            return;
        }

        if (idInput) {
            state.updateCartao(idInput, { nome, limite, diaFechamento: fechamento, diaVencimento: vencimento, cor });
        } else {
            state.addCartao({
                id: 'card_' + Date.now(),
                nome,
                limite,
                diaFechamento: fechamento,
                diaVencimento: vencimento,
                cor
            });
        }
        this.closeModal('modal-cartao');
    }

    saveContaFromModal() {
        const idInput = document.getElementById('modal-conta-id').value;
        const nome = document.getElementById('modal-conta-nome').value.trim();
        const banco = document.getElementById('modal-conta-banco').value.trim();
        const saldo = parseFloat(document.getElementById('modal-conta-saldo').value) || 0;
        const cor = document.getElementById('modal-conta-cor').value;

        if (!nome || !banco) {
            alert('Preencha Nome e Banco.');
            return;
        }
        
        if (idInput) {
            state.updateConta(idInput, { nome, banco, saldoInicial: saldo, cor });
        } else {
            state.addConta({
                id: 'conta_' + Date.now(),
                nome,
                banco,
                saldoInicial: saldo,
                cor
            });
        }
        this.closeModal('modal-conta');
    }

    saveReceitaFromModal() {
        const desc = document.getElementById('modal-rec-desc').value.trim();
        const data = document.getElementById('modal-rec-data').value;
        const contaId = document.getElementById('modal-rec-conta').value;
        const cat = document.getElementById('modal-rec-cat').value;
        const fixo = document.getElementById('modal-rec-fixo').value === 'true';
        const valor = parseFloat(document.getElementById('modal-rec-valor').value) || 0;

        if (!desc || !data || valor <= 0) {
            alert('Preencha a descrição, data e um valor positivo.');
            return;
        }

        state.addReceita({ desc, data, contaId, cat, fixo, valor });
        this.closeModal('modal-receita');
    }

    saveInvestimentoFromModal() {
        const nome = document.getElementById('modal-inv-nome').value.trim();
        const tipo = document.getElementById('modal-inv-tipo').value;
        const data = document.getElementById('modal-inv-data').value;
        const valor = parseFloat(document.getElementById('modal-inv-valor').value) || 0;
        const taxa = toNumber(document.getElementById('modal-inv-taxa').value, 0.85);

        if (!nome || !data || valor <= 0) {
            alert('Preencha o nome do ativo e o valor investido.');
            return;
        }

        state.addInvestimento({ nome, tipo, data, valor, taxa });
        this.closeModal('modal-investimento');
    }

    saveVaVrFromModal() {
        const desc = document.getElementById('modal-vavr-desc').value.trim();
        const beneficio = document.getElementById('modal-vavr-beneficio').value;
        const data = document.getElementById('modal-vavr-data').value;
        const valor = parseFloat(document.getElementById('modal-vavr-valor').value) || 0;
        const cat = document.getElementById('modal-vavr-cat').value;

        if (!desc || !data || valor <= 0) {
            alert('Preencha o estabelecimento e um valor positivo.');
            return;
        }

        state.addVaVrGasto({ desc, beneficio, data, valor, cat });
        this.closeModal('modal-vavr');
    }

    addRowInline(type) {
        if (type === 'despesas') tableRenderer.renderDespesasInlineAddRow('tbody-despesas', state.data.cartoes, state.data.contas, (item) => state.addCompra(item));
        else if (type === 'receitas') tableRenderer.renderReceitasInlineAddRow('tbody-receitas', state.data.contas, (item) => state.addReceita(item));
        else if (type === 'investimentos') tableRenderer.renderInvestimentosInlineAddRow('tbody-investimentos', (item) => state.addInvestimento(item));
        else if (type === 'vavr') tableRenderer.renderVaVrInlineAddRow('tbody-vavr', (item) => state.addVaVrGasto(item));
    }

    deleteCompra(id) {
        const d = state.data.despesas.find(x => x.id === id);
        const recorrente = d && !(d.tipo === 'Parcelado' && d.parcelas > 1) && (d.natureza === 'fixo_absoluto' || d.natureza === 'fixo_variavel' || d.natureza === 'Fixo');
        const aviso = recorrente
            ? 'Esta é uma despesa RECORRENTE: excluir apaga também todos os meses anteriores.\n\nPara apenas parar de cobrar daqui para frente, use o botão "Encerrar". Excluir mesmo assim?'
            : 'Tem certeza que deseja remover esta despesa?';
        if (confirm(aviso)) state.deleteCompra(id);
    }
    deleteCartao(id) {
        const v = state.contarVinculos(id);
        if (v.despesas > 0) {
            alert(`Este cartão não pode ser excluído: há ${v.despesas} despesa(s) vinculada(s) a ele.\n\nMova ou exclua essas despesas antes.`);
            return;
        }
        if (confirm('Atenção: Tem certeza que deseja remover este cartão?')) state.deleteCartao(id);
    }
    
    editConta(id) {
        const conta = state.data.contas.find(c => c.id === id);
        if (!conta) return;
        document.getElementById('modal-conta-id').value = conta.id;
        document.getElementById('modal-conta-nome').value = conta.nome;
        document.getElementById('modal-conta-banco').value = conta.banco;
        document.getElementById('modal-conta-saldo').value = conta.saldoInicial;
        document.getElementById('modal-conta-cor').value = conta.cor;
        this.openModal('modal-conta');
    }

    editCartao(id) {
        const cartao = state.data.cartoes.find(c => c.id === id);
        if (!cartao) return;
        document.getElementById('modal-cartao-id').value = cartao.id;
        document.getElementById('modal-cartao-nome').value = cartao.nome;
        document.getElementById('modal-cartao-limite').value = cartao.limite;
        document.getElementById('modal-cartao-fechamento').value = cartao.diaFechamento ?? cartao.fechamento ?? 5;
        document.getElementById('modal-cartao-vencimento').value = cartao.diaVencimento ?? cartao.vencimento ?? 10;
        document.getElementById('modal-cartao-cor').value = cartao.cor;
        this.openModal('modal-cartao');
    }

    deleteConta(id) {
        const v = state.contarVinculos(id);
        if (v.despesas + v.receitas > 0) {
            alert(`Esta conta não pode ser excluída: há ${v.despesas} despesa(s) e ${v.receitas} receita(s) vinculadas a ela.\n\nMova ou exclua esses lançamentos antes.`);
            return;
        }
        if (confirm('Atenção: Tem certeza que deseja remover esta conta bancária ou carteira?')) state.deleteConta(id);
    }
    deleteReceita(id) { if (confirm('Deseja remover este registro de receita ou entrada?')) state.deleteReceita(id); }
    deleteInvestimento(id) { if (confirm('Deseja remover este ativo da carteira?')) state.deleteInvestimento(id); }
    deleteVaVr(id) { if (confirm('Deseja remover este gasto com benefício?')) state.deleteVaVrGasto(id); }

    encerrarRecorrencia(id, mes) {
        if (confirm(`Encerrar esta despesa recorrente a partir de ${calcEngine.formatMesNome(mes)}? Os meses anteriores continuam no histórico.`)) {
            state.encerrarRecorrencia(id, mes);
        }
    }
    reativarRecorrencia(id) {
        if (confirm('Reativar esta despesa recorrente (voltará a ser cobrada todo mês)?')) state.reativarRecorrencia(id);
    }

    quitarCompra(id, mesAtual) {
        if (confirm('Deseja quitar todas as parcelas restantes desta compra? As parcelas futuras deixarão de aparecer nos meses seguintes.')) {
            state.quitarCompraParcelada(id, mesAtual);
        }
    }
    desquitarCompra(id) {
        if (confirm('Deseja desfazer a quitação antecipada desta compra?')) {
            state.desquitarCompraParcelada(id);
        }
    }

    editBenefitConfig(type) {
        const curVal = type === 'VA' ? state.data.beneficios.vaCarga : state.data.beneficios.vrCarga;
        const newVal = prompt(`Informe a nova carga mensal para o Vale ${type === 'VA' ? 'Alimentação' : 'Refeição'} (R$):`, curVal);
        if (newVal !== null && !isNaN(parseFloat(newVal))) {
            const val = parseFloat(newVal);
            if (type === 'VA') state.updateBeneficiosConfig({ vaCarga: val });
            else state.updateBeneficiosConfig({ vrCarga: val });
        }
    }

    populateCategorias() {
        const select = document.getElementById('filter-categoria');
        if (!select) return;

        const cats = new Set(state.data.despesas.map(d => d.cat || 'Outros'));
        const catArray = Array.from(cats).sort();

        const currentActive = select.value || 'ALL';

        let html = `<option value="ALL">Todas as Categorias</option>`;
        catArray.forEach(c => {
            html += `<option value="${escapeHtml(c)}">${escapeHtml(c)}</option>`;
        });

        select.innerHTML = html;
        select.value = currentActive;
    }

    // =========================================================================
    // INTEGRAÇÃO DIRETA IPHONE (APPLE PAY & NOTIFICAÇÕES VIA WEBHOOK)
    // =========================================================================

    getIphoneWebhookUrl(includeTextParam = false) {
        const origin = typeof window !== 'undefined' ? window.location.origin : 'https://gestao-financeira-eta-one.vercel.app';
        const uid = state.userId || 'SEU_UID';
        const token = state.data.config.webhookToken || '';
        const base = `${origin}/api/webhook?uid=${encodeURIComponent(uid)}&token=${encodeURIComponent(token)}`;
        return includeTextParam ? `${base}&text=` : base;
    }

    updateIphoneSyncBadge(data = state.data) {
        const badge = document.getElementById('iphone-pending-badge');
        const count = Array.isArray(data.webhookPendentes) ? data.webhookPendentes.length : 0;
        if (badge) {
            if (count > 0) {
                badge.textContent = String(count);
                badge.style.display = 'inline-block';
            } else {
                badge.style.display = 'none';
            }
        }
        const modal = document.getElementById('modal-iphone-sync');
        if (modal && modal.classList.contains('active')) {
            this.renderIphoneSyncModal();
        }
    }

    updateNotificacoesBadge(data = state.data) {
        const badge = document.getElementById('notif-unread-badge');
        const notifs = Array.isArray(data.webhookNotificacoes) ? data.webhookNotificacoes : [];
        const unreadCount = notifs.filter(n => !n.validada).length;
        if (badge) {
            if (unreadCount > 0) {
                badge.textContent = unreadCount > 99 ? '99+' : String(unreadCount);
                badge.style.display = 'inline-block';
            } else {
                badge.style.display = 'none';
            }
        }
        const modal = document.getElementById('modal-notificacoes');
        if (modal && modal.classList.contains('active')) {
            this.renderNotificacoesModal();
        }
    }

    openNotificacoesModal() {
        this.renderNotificacoesModal();
        this.openModal('modal-notificacoes');
    }

    renderNotificacoesModal() {
        const listEl = document.getElementById('notificacoes-list');
        const summaryEl = document.getElementById('notif-summary-text');
        if (!listEl) return;

        const notifs = Array.isArray(state.data.webhookNotificacoes) ? state.data.webhookNotificacoes : [];
        const pendentesCount = notifs.filter(n => !n.validada).length;
        if (summaryEl) {
            summaryEl.textContent = pendentesCount > 0
                ? `${pendentesCount} transaç${pendentesCount === 1 ? 'ão' : 'ões'} pendente${pendentesCount === 1 ? '' : 's'} de validação`
                : 'Todas as transações validadas';
        }

        const buildOrigensOptions = () => {
            let opts = '<option value="">Selecione um cartão ou conta...</option>';
            if ((state.data.cartoes || []).length > 0) {
                opts += '<optgroup label="Cartões de Crédito">';
                state.data.cartoes.forEach(c => {
                    opts += `<option value="${escapeHtml(c.id)}">💳 ${escapeHtml(c.nome)} - Crédito</option>`;
                });
                opts += '</optgroup>';
            }
            if ((state.data.contas || []).length > 0) {
                opts += '<optgroup label="Contas / Débito">';
                state.data.contas.forEach(c => {
                    opts += `<option value="${escapeHtml(c.id)}">🏦 ${escapeHtml(c.banco)} - ${escapeHtml(c.nome)}</option>`;
                });
                opts += '</optgroup>';
            }
            return opts;
        };
        const origensOptsHtml = buildOrigensOptions();

        if (notifs.length === 0) {
            listEl.innerHTML = `<div style="text-align:center; padding:32px 16px; color:var(--text-muted); font-size:13px;">
                Nenhuma transação recebida pelo Webhook ainda. Quando uma compra chegar pela automação, aparecerá aqui para você validar.
            </div>`;
        } else {
            const resolveOrigemNome = (origemId, bankHint) => {
                const card = (state.data.cartoes || []).find(c => c.id === origemId);
                if (card) return `💳 ${card.nome} - Crédito`;
                const conta = (state.data.contas || []).find(c => c.id === origemId);
                if (conta) return `🏦 ${conta.nome} - Conta`;
                return bankHint ? `⚠️ Cartão não associado (${bankHint})` : '⚠️ Cartão não identificado';
            };

            listEl.innerHTML = notifs.map(n => {
                const isRec = n.entryType === 'receita';
                const valorFmt = tableRenderer.formatCurrency(n.valorTotal);
                const parcBadge = n.parcelas > 1 ? ` (${n.parcelas}x de ${tableRenderer.formatCurrency(n.valorParcela)})` : '';
                const needsCardAssoc = !n.validada && (n.origemNaoIdentificada || !n.origemId);
                const origemNome = resolveOrigemNome(n.origemId, n.bankHint);

                let statusBadge = '';
                if (needsCardAssoc) {
                    statusBadge = `<span class="badge" style="font-size:10px; background:rgba(239,68,68,0.18); color:#f87171; border:1px solid rgba(239,68,68,0.35);">⚠️ Cartão não identificado</span>`;
                } else if (n.mode === 'revisar' && !n.validada) {
                    statusBadge = `<span class="badge" style="font-size:10px; background:rgba(245,158,11,0.18); color:#fbbf24; border:1px solid rgba(245,158,11,0.35);">Aguardando aprovação</span>`;
                } else if (n.mode === 'descartado') {
                    statusBadge = `<span class="badge" style="font-size:10px; background:rgba(148,163,184,0.15); color:#94a3b8;">Descartada</span>`;
                } else if (n.validada) {
                    statusBadge = `<span class="badge" style="font-size:10px; background:rgba(16,185,129,0.16); color:#34d399;">✓ Validada</span>`;
                } else {
                    statusBadge = `<span class="badge" style="font-size:10px; background:rgba(56,189,248,0.16); color:#38bdf8;">Nova (não validada)</span>`;
                }

                let actionsHtml = '';
                if (needsCardAssoc) {
                    actionsHtml = `
                        <button class="btn btn-outline btn-sm text-danger" onclick="app.descartarItemIphone('${escapeHtml(n.txId || '')}')">Descartar</button>
                    `;
                } else if (n.mode === 'revisar' && !n.validada && n.txId) {
                    actionsHtml = `
                        <button class="btn btn-success btn-sm" onclick="app.aprovarItemIphone('${escapeHtml(n.txId)}')">Aprovar</button>
                        <button class="btn btn-outline btn-sm text-danger" onclick="app.descartarItemIphone('${escapeHtml(n.txId)}')">Descartar</button>
                    `;
                } else if (!n.validada) {
                    actionsHtml = `
                        <button class="btn btn-success btn-sm" onclick="app.validarNotificacao('${escapeHtml(n.id)}')">✓ Validar</button>
                        <button class="btn btn-outline btn-sm text-danger" title="Recusar e excluir lançamento de Despesas/Receitas" onclick="app.excluirNotificacao('${escapeHtml(n.id)}', true)">Recusar</button>
                    `;
                } else {
                    actionsHtml = `
                        <button class="btn btn-outline btn-sm" style="opacity:0.7;" title="Remover do histórico" onclick="app.excluirNotificacao('${escapeHtml(n.id)}', false)">Remover</button>
                    `;
                }

                const assocBoxHtml = needsCardAssoc ? `
                    <div style="margin-top:6px; padding:8px 10px; border-radius:8px; background:rgba(239,68,68,0.08); border:1px dashed rgba(239,68,68,0.35); display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
                        <span style="font-size:11.5px; color:#fca5a5;">Esta compra não foi associada a nenhum cartão:</span>
                        <select id="notif-select-origem-${escapeHtml(n.id)}" class="form-select" style="flex:1; min-width:180px; font-size:12px; padding:5px 8px;">
                            ${origensOptsHtml}
                        </select>
                        <button class="btn btn-primary btn-sm" onclick="app.associarOrigemNotificacao('${escapeHtml(n.id)}')">Associar e Aprovar</button>
                    </div>
                ` : '';

                return `
                    <div style="padding:12px 14px; border-radius:10px; background:${n.validada ? 'rgba(255,255,255,0.03)' : (needsCardAssoc ? 'rgba(239,68,68,0.05)' : 'rgba(56,189,248,0.06)')}; border:1px solid ${n.validada ? 'rgba(255,255,255,0.08)' : (needsCardAssoc ? 'rgba(239,68,68,0.35)' : 'rgba(56,189,248,0.28)')}; display:flex; flex-direction:column; gap:8px;">
                        <div style="display:flex; justify-content:space-between; align-items:flex-start; gap:12px; flex-wrap:wrap;">
                            <div style="flex:1; min-width:200px;">
                                <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
                                    <span style="font-weight:700; font-size:13.5px;">${isRec ? '🟢' : '🔴'} ${escapeHtml(n.descricao)}</span>
                                    ${statusBadge}
                                </div>
                                <div style="font-size:11.5px; color:var(--text-secondary); margin-top:4px;">
                                    ${tableRenderer.formatDate(n.data)} • ${escapeHtml(origemNome)} • ${escapeHtml(n.categoria)}
                                </div>
                                ${n.rawText ? `<div style="font-size:11px; color:var(--text-muted); margin-top:4px; font-style:italic; opacity:0.85;">"${escapeHtml(n.rawText)}"</div>` : ''}
                            </div>
                            <div style="display:flex; flex-direction:column; align-items:flex-end; gap:8px;">
                                <div style="font-weight:700; font-size:14.5px;" class="${isRec ? 'emerald-text' : 'rose-text'}">${valorFmt}${parcBadge}</div>
                                <div style="display:flex; gap:6px;">${actionsHtml}</div>
                            </div>
                        </div>
                        ${assocBoxHtml}
                    </div>
                `;
            }).join('');
        }

        // Renderiza seção de notificações recusadas automaticamente
        const recListEl = document.getElementById('notificacoes-recusadas-list');
        const recCountEl = document.getElementById('notif-recusadas-count');
        const recusadas = Array.isArray(state.data.webhookRecusadas) ? state.data.webhookRecusadas : [];
        if (recCountEl) recCountEl.textContent = String(recusadas.length);
        if (recListEl) {
            if (recusadas.length === 0) {
                recListEl.innerHTML = `<div style="font-size:12px; color:var(--text-muted); padding:8px 0;">Nenhuma notificação recusada automaticamente.</div>`;
            } else {
                recListEl.innerHTML = recusadas.map(r => `
                    <div style="padding:9px 12px; border-radius:8px; background:rgba(255,255,255,0.02); border:1px solid rgba(255,255,255,0.07); font-size:12px;">
                        <div style="display:flex; justify-content:space-between; align-items:center; gap:8px;">
                            <strong style="color:var(--text-secondary);">${escapeHtml(r.descricao || 'Notificação')}</strong>
                            <span style="font-size:11px; color:#94a3b8;">${tableRenderer.formatDate(r.data)}</span>
                        </div>
                        <div style="font-size:11px; color:#f87171; margin-top:2px;">Motivo: ${escapeHtml(r.motivo || 'Não é uma compra')}</div>
                        ${r.rawText ? `<div style="font-size:11px; color:var(--text-muted); margin-top:3px; font-style:italic;">"${escapeHtml(r.rawText)}"</div>` : ''}
                    </div>
                `).join('');
            }
        }
    }

    associarOrigemNotificacao(notifId) {
        const sel = document.getElementById(`notif-select-origem-${notifId}`);
        const selectedOrigemId = sel ? sel.value : '';
        if (!selectedOrigemId) {
            state.notice('Selecione um cartão ou conta antes de associar.', 'warning');
            return;
        }
        state.associarOrigemWebhookNotificacao(notifId, selectedOrigemId);
        this.renderNotificacoesModal();
        this.updateNotificacoesBadge();
        this.updateIphoneSyncBadge();
        state.notice('✅ Compra associada ao cartão/conta com sucesso!', 'info');
    }

    limparNotificacoesRecusadas() {
        state.limparWebhookRecusadas();
        this.renderNotificacoesModal();
        state.notice('Histórico de notificações recusadas limpo.', 'info');
    }

    validarNotificacao(id) {
        state.validarWebhookNotificacao(id);
        this.renderNotificacoesModal();
        this.updateNotificacoesBadge();
    }

    validarTodasNotificacoes() {
        state.validarTodasWebhookNotificacoes();
        this.renderNotificacoesModal();
        this.updateNotificacoesBadge();
        state.notice('✓ Todas as notificações foram marcadas como validadas!', 'info');
    }

    limparNotificacoesValidadas() {
        state.limparWebhookNotificacoesValidadas();
        this.renderNotificacoesModal();
        this.updateNotificacoesBadge();
    }

    excluirNotificacao(id, excluirLancamento = false) {
        if (excluirLancamento && !confirm('Excluir também o lançamento em Despesas/Receitas?')) return;
        state.removerWebhookNotificacao(id, excluirLancamento);
        this.renderNotificacoesModal();
        this.updateNotificacoesBadge();
    }

    openIphoneSyncModal() {
        this.renderIphoneSyncModal();
        this.openModal('modal-iphone-sync');
    }

    renderIphoneSyncModal() {
        const urlInput = document.getElementById('iphone-webhook-url');
        if (urlInput) urlInput.value = this.getIphoneWebhookUrl();

        const modoSelect = document.getElementById('iphone-webhook-modo');
        if (modoSelect) modoSelect.value = state.data.config.webhookModo || 'direto';

        const cartaoSelect = document.getElementById('iphone-webhook-cartao');
        if (cartaoSelect) {
            let html = `<option value="">Automático (1º cartão ou pelo nome do banco)</option>`;
            state.data.cartoes.forEach(c => {
                html += `<option value="${escapeHtml(c.id)}">${escapeHtml(c.nome)}</option>`;
            });
            cartaoSelect.innerHTML = html;
            cartaoSelect.value = state.data.config.webhookCartaoPadrao || '';
        }

        const contaSelect = document.getElementById('iphone-webhook-conta');
        if (contaSelect) {
            let html = `<option value="">Automático (1ª conta ou pelo nome do banco)</option>`;
            state.data.contas.forEach(c => {
                html += `<option value="${escapeHtml(c.id)}">${escapeHtml(c.banco)} - ${escapeHtml(c.nome)}</option>`;
            });
            contaSelect.innerHTML = html;
            contaSelect.value = state.data.config.webhookContaPadrao || '';
        }

        // Renderiza mapeamento de finais (4 dígitos) e apelidos de cada cartão
        const aliasesContainer = document.getElementById('iphone-card-aliases-list');
        if (aliasesContainer) {
            if (state.data.cartoes.length === 0) {
                aliasesContainer.innerHTML = `<div style="font-size:12px; color:var(--text-muted);">Nenhum cartão cadastrado ainda (o sistema criará automaticamente na primeira compra ou você pode criar em "+ Novo Cartão").</div>`;
            } else {
                aliasesContainer.innerHTML = state.data.cartoes.map(c => `
                    <div style="display:flex; align-items:center; gap:10px;">
                        <span style="min-width:160px; font-size:12px; font-weight:600;">💳 ${escapeHtml(c.nome)}</span>
                        <input type="text" class="form-input" style="font-size:12px; padding:6px 10px;"
                            placeholder="Ex: 1234, 5678, Carbon (separe por vírgula)"
                            value="${escapeHtml(c.apelidos || '')}"
                            onchange="app.saveCardAliases('${escapeHtml(c.id)}', this.value)">
                    </div>
                `).join('');
            }
        }

        // Renderiza lista de pendentes (se houver)
        const pendingSection = document.getElementById('iphone-pending-section');
        const pendingList = document.getElementById('iphone-pending-list');
        const pendentes = Array.isArray(state.data.webhookPendentes) ? state.data.webhookPendentes : [];

        if (pendingSection && pendingList) {
            if (pendentes.length === 0) {
                pendingSection.style.display = 'none';
                pendingList.innerHTML = '';
            } else {
                pendingSection.style.display = 'block';
                pendingList.innerHTML = pendentes.map(p => {
                    const isRec = p.entryType === 'receita';
                    const valorFmt = tableRenderer.formatCurrency(p.valorTotal);
                    const parcBadge = p.parcelas > 1 ? ` (${p.parcelas}x de ${tableRenderer.formatCurrency(p.valorParcela)})` : '';
                    return `
                        <div style="display:flex; justify-content:space-between; align-items:center; gap:10px; padding:10px 12px; border-radius:8px; background:rgba(0,0,0,0.4); border:1px solid rgba(255,255,255,0.08);">
                            <div style="flex:1;">
                                <div style="font-weight:600; font-size:13px;">
                                    ${isRec ? '🟢 Receita' : '🔴 Despesa'}: ${escapeHtml(p.descricao)}
                                    <span style="color:var(--text-muted); font-size:11px; margin-left:6px;">(${escapeHtml(p.categoria)})</span>
                                </div>
                                <div style="font-size:11px; color:var(--text-muted); margin-top:2px;">
                                    Data: ${tableRenderer.formatDate(p.data)} ${p.bankHint ? `• Banco detectado: ${escapeHtml(p.bankHint)}` : ''}
                                </div>
                            </div>
                            <div style="font-weight:700; font-size:14px;" class="${isRec ? 'emerald-text' : 'rose-text'}">
                                ${valorFmt}${parcBadge}
                            </div>
                            <div style="display:flex; gap:6px;">
                                <button class="btn btn-success btn-sm" onclick="app.aprovarItemIphone('${escapeHtml(p.id)}')">Aprovar</button>
                                <button class="btn btn-outline btn-sm text-danger" onclick="app.descartarItemIphone('${escapeHtml(p.id)}')">Descartar</button>
                            </div>
                        </div>
                    `;
                }).join('');
            }
        }
    }

    copyIphoneWebhookUrl() {
        const url = this.getIphoneWebhookUrl();
        if (navigator.clipboard && navigator.clipboard.writeText) {
            navigator.clipboard.writeText(url).then(() => {
                state.notice('✅ URL do Webhook copiada para a área de transferência!', 'info');
            }).catch(() => {
                prompt('Copie a URL do seu Webhook:', url);
            });
        } else {
            prompt('Copie a URL do seu Webhook:', url);
        }
    }

    switchMobileGuideOS(os = 'ios') {
        const iosBox = document.getElementById('mobile-guide-ios');
        const andBox = document.getElementById('mobile-guide-android');
        const btnIos = document.getElementById('btn-guide-ios');
        const btnAnd = document.getElementById('btn-guide-android');
        if (os === 'android') {
            if (iosBox) iosBox.style.display = 'none';
            if (andBox) andBox.style.display = 'block';
            if (btnIos) btnIos.className = 'btn btn-outline btn-sm';
            if (btnAnd) btnAnd.className = 'btn btn-primary btn-sm';
        } else {
            if (iosBox) iosBox.style.display = 'block';
            if (andBox) andBox.style.display = 'none';
            if (btnIos) btnIos.className = 'btn btn-primary btn-sm';
            if (btnAnd) btnAnd.className = 'btn btn-outline btn-sm';
        }
    }

    copyAndroidMacrodroidJson() {
        const jsonStr = '{"app":"{not_app_name}","pacote":"{not_app_package}","titulo":"{not_title}","subtitulo":"{not_sub_text}","corpo":"{not_text}"}';
        if (navigator.clipboard && navigator.clipboard.writeText) {
            navigator.clipboard.writeText(jsonStr).then(() => {
                state.notice('🤖 JSON para MacroDroid (Android) copiado para a área de transferência!', 'info');
            }).catch(() => {
                prompt('Copie o JSON abaixo e cole no Corpo da Solicitação HTTP do MacroDroid:', jsonStr);
            });
        } else {
            prompt('Copie o JSON abaixo e cole no Corpo da Solicitação HTTP do MacroDroid:', jsonStr);
        }
    }

    regenerateIphoneToken() {
        if (!confirm('Gerar um novo token vai invalidar a URL antiga nos Atalhos do seu iPhone (você precisará colar a nova URL lá). Continuar?')) return;
        state.regenerateWebhookToken();
        this.renderIphoneSyncModal();
        state.notice('🔑 Novo token de segurança gerado e sincronizado com a nuvem!', 'info');
    }

    saveIphoneWebhookPrefs() {
        const modo = document.getElementById('iphone-webhook-modo')?.value || 'direto';
        const cartao = document.getElementById('iphone-webhook-cartao')?.value || '';
        const conta = document.getElementById('iphone-webhook-conta')?.value || '';
        state.updateConfigBatch({
            webhookModo: modo,
            webhookCartaoPadrao: cartao,
            webhookContaPadrao: conta
        });
    }

    saveCardAliases(cardId, aliasesStr) {
        state.updateCartao(cardId, { apelidos: String(aliasesStr || '').trim() });
        state.notice('✅ Finais/apelidos do cartão salvos!', 'info');
    }

    async testarWebhookIphone() {
        const input = document.getElementById('iphone-test-input');
        const btn = document.getElementById('btn-iphone-test-send');
        const resBox = document.getElementById('iphone-test-result');
        const text = (input?.value || '').trim();
        if (!text) {
            alert('Digite um texto de notificação para testar.');
            return;
        }

        if (btn) {
            btn.disabled = true;
            btn.textContent = 'Enviando...';
        }
        if (resBox) {
            resBox.style.display = 'block';
            resBox.style.color = '#94a3b8';
            resBox.textContent = 'Processando no Webhook...';
        }

        try {
            // Garante que o token atual já foi gravado na nuvem antes do teste
            state.flushCloud();

            const url = this.getIphoneWebhookUrl(false);
            const response = await fetch(url, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ text })
            });
            const data = await response.json().catch(() => null);

            if (response.ok && data && data.ok) {
                if (resBox) {
                    resBox.style.color = '#10b981';
                    resBox.textContent = data.mensagem;
                }
            } else {
                // Fallback local caso esteja rodando em ambiente de desenvolvimento sem /api/webhook
                const parsed = parseBankNotification({ text });
                if (parsed.ignorado) {
                    if (resBox) {
                        resBox.style.color = '#94a3b8';
                        resBox.textContent = 'ℹ️ Notificação informativa/promocional ignorada automaticamente.';
                    }
                } else if (parsed.valorTotal > 0) {
                    state.ingestWebhookTransaction(parsed, 'local_test_' + Date.now());
                    state.save();
                    if (resBox) {
                        resBox.style.color = '#10b981';
                        resBox.textContent = `✅ Simulado com sucesso: ${parsed.descricao} — ${tableRenderer.formatCurrency(parsed.valorTotal)} (${parsed.categoria})`;
                    }
                    this.renderIphoneSyncModal();
                } else if (resBox) {
                    resBox.style.color = '#ef4444';
                    resBox.textContent = (data && data.erro) || 'Não foi possível identificar o valor na mensagem.';
                }
            }
        } catch (err) {
            const parsed = parseBankNotification({ text });
            if (parsed.ignorado) {
                if (resBox) {
                    resBox.style.color = '#94a3b8';
                    resBox.textContent = 'ℹ️ Notificação informativa/promocional ignorada automaticamente.';
                }
            } else if (parsed.valorTotal > 0) {
                state.ingestWebhookTransaction(parsed, 'local_test_' + Date.now());
                state.save();
                if (resBox) {
                    resBox.style.color = '#10b981';
                    resBox.textContent = `✅ Lançado: ${parsed.descricao} — ${tableRenderer.formatCurrency(parsed.valorTotal)} (${parsed.categoria})`;
                }
                this.renderIphoneSyncModal();
            } else if (resBox) {
                resBox.style.color = '#ef4444';
                resBox.textContent = 'Erro ao testar: ' + err.message;
            }
        } finally {
            if (btn) {
                btn.disabled = false;
                btn.textContent = 'Enviar Teste Real';
            }
        }
    }

    aprovarItemIphone(id) {
        state.aprovarWebhookPendente(id);
        this.renderIphoneSyncModal();
    }

    aprovarTodosIphone() {
        state.aprovarTodosWebhookPendentes();
        this.renderIphoneSyncModal();
    }

    descartarItemIphone(id) {
        state.descartarWebhookPendente(id);
        this.renderIphoneSyncModal();
    }

    // =========================================================================
    // MÓDULO NEXUS AI ADVISOR (INSIGHTS AUTOMÁTICOS, ORÇAMENTOS & CHAT GEMINI)
    // =========================================================================

    renderAiDashboardInsights(data = state.data) {
        const analysis = aiAdvisor.analyzeFinances(data);
        this._lastAiAnalysis = analysis;

        // 1. Score Badge
        const scoreBadge = document.getElementById('ai-health-score-badge');
        if (scoreBadge) {
            scoreBadge.textContent = `Score: ${analysis.score}/100 • ${analysis.nivelSaude}`;
            if (analysis.score >= 70) {
                scoreBadge.style.background = 'rgba(16, 185, 129, 0.18)';
                scoreBadge.style.color = '#34d399';
                scoreBadge.style.borderColor = 'rgba(16, 185, 129, 0.35)';
            } else if (analysis.score >= 50) {
                scoreBadge.style.background = 'rgba(245, 158, 11, 0.18)';
                scoreBadge.style.color = '#fbbf24';
                scoreBadge.style.borderColor = 'rgba(245, 158, 11, 0.35)';
            } else {
                scoreBadge.style.background = 'rgba(239, 68, 68, 0.18)';
                scoreBadge.style.color = '#f87171';
                scoreBadge.style.borderColor = 'rgba(239, 68, 68, 0.35)';
            }
        }

        // 2. Feed de Insights Automáticos
        const feedEl = document.getElementById('ai-insights-feed');
        if (feedEl) {
            const palette = {
                danger: { bg: 'rgba(239, 68, 68, 0.1)', border: 'rgba(239, 68, 68, 0.35)', color: '#f87171', badge: '🔴 Alerta Crítico' },
                warn: { bg: 'rgba(245, 158, 11, 0.1)', border: 'rgba(245, 158, 11, 0.35)', color: '#fbbf24', badge: '🟡 Atenção' },
                info: { bg: 'rgba(6, 182, 212, 0.1)', border: 'rgba(6, 182, 212, 0.35)', color: '#22d3ee', badge: '🔵 Radar IA' },
                success: { bg: 'rgba(16, 185, 129, 0.1)', border: 'rgba(16, 185, 129, 0.35)', color: '#34d399', badge: '🟢 Positivo' }
            };

            const list = analysis.insights.slice(0, 6);
            if (list.length === 0) {
                feedEl.innerHTML = `
                    <div style="padding: 16px; border-radius: 12px; background: rgba(255,255,255,0.03); font-size: 14px; color: var(--text-secondary);">
                        Nenhum alerta crítico identificado em ${escapeHtml(analysis.mesNome)}. Seus gastos estão dentro dos parâmetros esperados.
                    </div>
                `;
            } else {
                feedEl.innerHTML = list.map(ins => {
                    const st = palette[ins.tipo] || palette.info;
                    return `
                        <div style="padding: 16px 18px; border-radius: 12px; background: ${st.bg}; border: 1px solid ${st.border}; display: flex; flex-direction: column; gap: 8px;">
                            <div style="display: flex; justify-content: space-between; align-items: flex-start; gap: 10px;">
                                <strong style="font-size: 14.5px; color: ${st.color}; line-height: 1.35;">${escapeHtml(ins.titulo)}</strong>
                                <span style="font-size: 11.5px; font-weight: 600; opacity: 0.9; white-space: nowrap;">${st.badge}</span>
                            </div>
                            <p style="margin: 0; font-size: 13.5px; color: var(--text-primary); opacity: 0.9; line-height: 1.55;">
                                ${escapeHtml(ins.descricao)}
                            </p>
                        </div>
                    `;
                }).join('');
            }
        }

        // 3. Termômetro de Orçamentos por Categoria
        const barsEl = document.getElementById('ai-category-budgets-bars');
        const summaryEl = document.getElementById('ai-budget-total-summary');
        if (summaryEl) {
            const pctTotal = analysis.totalOrcamentoConfigurado > 0
                ? ((analysis.gastoMeuMes / analysis.totalOrcamentoConfigurado) * 100).toFixed(0)
                : 0;
            summaryEl.textContent = `Total Meu: ${tableRenderer.formatCurrency(analysis.gastoMeuMes)} de ${tableRenderer.formatCurrency(analysis.totalOrcamentoConfigurado)} (${pctTotal}%)`;
        }

        if (barsEl) {
            barsEl.innerHTML = analysis.categoriasStatus.map(c => {
                const barColor = c.status === 'estourado' ? '#ef4444' : (c.status === 'alerta' ? '#f59e0b' : '#10b981');
                const widthPct = Math.min(100, Math.max(0, c.pct));
                return `
                    <div style="padding: 14px 16px; border-radius: 12px; background: rgba(0, 0, 0, 0.35); border: 1px solid rgba(255, 255, 255, 0.08);">
                        <div style="display: flex; justify-content: space-between; align-items: center; font-size: 14px; margin-bottom: 8px;">
                            <strong style="color: var(--text-primary);">${escapeHtml(c.categoria)}</strong>
                            <span style="color: ${barColor}; font-weight: 800; font-size: 14px;">${c.pct.toFixed(0)}%</span>
                        </div>
                        <div style="width: 100%; height: 9px; border-radius: 999px; background: rgba(255,255,255,0.1); overflow: hidden; margin-bottom: 8px;">
                            <div style="width: ${widthPct}%; height: 100%; background: ${barColor}; border-radius: 999px; transition: width 0.3s ease;"></div>
                        </div>
                        <div style="display: flex; justify-content: space-between; font-size: 12.5px; color: var(--text-secondary);">
                            <span>Gasto: <strong style="color:var(--text-primary);">${tableRenderer.formatCurrency(c.gasto)}</strong></span>
                            <span>Teto: ${tableRenderer.formatCurrency(c.orcamento)}</span>
                        </div>
                    </div>
                `;
            }).join('');
        }

        this.renderConfiguracoesPage(data);
    }

    renderConfiguracoesPage(data = state.data) {
        const budgets = aiAdvisor.getBudgets(data.config);
        const allCats = new Set([
            ...Object.keys(DEFAULT_CATEGORY_BUDGETS),
            ...Object.keys(budgets),
            ...(data.despesas || []).map(d => d.cat || 'Outros')
        ]);

        const htmlInputs = Array.from(allCats).map(cat => {
            const val = Number(budgets[cat]) || 0;
            return `
                <div class="form-group">
                    <label>${escapeHtml(cat)} (R$ / mês)</label>
                    <input type="number" class="form-input ai-budget-cat-input" data-cat="${escapeHtml(cat)}" step="50" min="0" value="${val}">
                </div>
            `;
        }).join('');

        const cfgContainer = document.getElementById('config-orcamentos-inputs');
        if (cfgContainer && !cfgContainer.contains(document.activeElement)) {
            cfgContainer.innerHTML = htmlInputs;
        }

        const vaInput = document.getElementById('cfg-va-carga');
        if (vaInput && document.activeElement !== vaInput) vaInput.value = data.beneficios?.vaCarga ?? 800;
        const vrInput = document.getElementById('cfg-vr-carga');
        if (vrInput && document.activeElement !== vrInput) vrInput.value = data.beneficios?.vrCarga ?? 1000;
        const gemInput = document.getElementById('cfg-gemini-key');
        if (gemInput && document.activeElement !== gemInput) gemInput.value = data.config?.geminiApiKey || '';
    }

    saveBeneficiosFromConfigPage() {
        const va = parseFloat(document.getElementById('cfg-va-carga')?.value);
        const vr = parseFloat(document.getElementById('cfg-vr-carga')?.value);
        const patch = {};
        if (Number.isFinite(va) && va >= 0) patch.vaCarga = va;
        if (Number.isFinite(vr) && vr >= 0) patch.vrCarga = vr;
        state.updateBeneficiosConfig(patch);
        state.notice('✅ Cargas de VA / VR atualizadas!', 'info');
    }

    saveGeminiKeyFromConfigPage() {
        const key = (document.getElementById('cfg-gemini-key')?.value || '').trim();
        state.updateConfig('geminiApiKey', key);
        state.flushCloud();
        state.notice(key ? '🔑 Chave Google Gemini salva com sucesso!' : 'Chave Gemini removida.', 'info');
    }

    openAiOrcamentosModal() {
        const container = document.getElementById('ai-orcamentos-inputs');
        if (!container) return;

        const budgets = aiAdvisor.getBudgets(state.data.config);
        const allCats = new Set([
            ...Object.keys(DEFAULT_CATEGORY_BUDGETS),
            ...Object.keys(budgets),
            ...(state.data.despesas || []).map(d => d.cat || 'Outros')
        ]);

        container.innerHTML = Array.from(allCats).map(cat => {
            const val = Number(budgets[cat]) || 0;
            return `
                <div class="form-group">
                    <label>${escapeHtml(cat)} (R$ / mês)</label>
                    <input type="number" class="form-input ai-budget-cat-input" data-cat="${escapeHtml(cat)}" step="50" min="0" value="${val}">
                </div>
            `;
        }).join('');

        this.openModal('modal-ai-orcamentos');
    }

    autoSugerirOrcamentosIA() {
        const analysis = aiAdvisor.analyzeFinances(state.data);
        const inputs = document.querySelectorAll('.ai-budget-cat-input');
        inputs.forEach(inp => {
            const cat = inp.getAttribute('data-cat');
            const st = analysis.categoriasStatus.find(c => c.categoria === cat);
            const gastoAtual = st ? st.gasto : 0;
            const padrao = DEFAULT_CATEGORY_BUDGETS[cat] || 400;
            // Sugere o gasto atual com +15% de margem (arredondado para múltiplo de 50) ou o padrão
            const sugerido = gastoAtual > 0
                ? Math.max(100, Math.ceil((gastoAtual * 1.15) / 50) * 50)
                : padrao;
            inp.value = sugerido;
        });
        state.notice('✨ Metas calibradas com base nos seus gastos atuais (+15% de margem). Clique em "Salvar Metas" para aplicar!', 'info');
    }

    saveAiOrcamentos() {
        const novos = {};
        document.querySelectorAll('.ai-budget-cat-input').forEach(inp => {
            const cat = inp.getAttribute('data-cat');
            const val = Math.max(0, parseFloat(inp.value) || 0);
            if (cat) novos[cat] = val;
        });
        state.updateConfig('orcamentosCategorias', novos);
        this.closeModal('modal-ai-orcamentos');
        state.notice('🎯 Metas de orçamento por categoria atualizadas!', 'info');
    }

    formatAiMarkdown(text) {
        const safe = escapeHtml(String(text || ''));
        return safe
            .replace(/\*\*(.+?)\*\*/g, '<strong style="color:#f8fafc;">$1</strong>')
            .replace(/\*(.+?)\*/g, '<em>$1</em>')
            .replace(/`(.+?)`/g, '<code style="background:rgba(255,255,255,0.1); padding:1px 5px; border-radius:4px;">$1</code>')
            .replace(/\n/g, '<br>');
    }

    appendAiChatMessage(role, text, badge = '') {
        const historyEl = document.getElementById('ai-chat-history');
        if (!historyEl) return;

        const isUser = role === 'user';
        const msgDiv = document.createElement('div');
        msgDiv.style.cssText = isUser
            ? 'align-self: flex-end; max-width: 82%; padding: 10px 14px; border-radius: 12px 12px 2px 12px; background: rgba(147, 51, 234, 0.28); border: 1px solid rgba(168, 85, 247, 0.45); color: #f8fafc;'
            : 'align-self: flex-start; max-width: 92%; padding: 12px 14px; border-radius: 12px 12px 12px 2px; background: rgba(255, 255, 255, 0.05); border: 1px solid rgba(255, 255, 255, 0.1); color: #e2e8f0;';

        const headerHtml = !isUser
            ? `<div style="font-size:11px; font-weight:700; color:#c084fc; margin-bottom:4px;">✨ Nexus AI Advisor ${badge ? `<span style="font-weight:400; opacity:0.75;">• ${escapeHtml(badge)}</span>` : ''}</div>`
            : '';

        msgDiv.innerHTML = `${headerHtml}<div>${this.formatAiMarkdown(text)}</div>`;
        historyEl.appendChild(msgDiv);
        historyEl.scrollTop = historyEl.scrollHeight;
    }

    openAiAdvisorModal() {
        const keyInput = document.getElementById('ai-gemini-key-input');
        if (keyInput) keyInput.value = state.data.config.geminiApiKey || '';

        const historyEl = document.getElementById('ai-chat-history');
        if (historyEl && historyEl.children.length === 0) {
            const initialDiagnosis = aiAdvisor.answerLocalQuestion('diagnóstico geral', state.data, this._lastAiAnalysis);
            this.appendAiChatMessage('assistant', initialDiagnosis, 'Análise Instantânea');
        }
        this.openModal('modal-ai-advisor');
    }

    saveGeminiApiKey() {
        const keyInput = document.getElementById('ai-gemini-key-input');
        const key = (keyInput?.value || '').trim();
        state.updateConfig('geminiApiKey', key);
        state.flushCloud();
        state.notice(key ? '🔑 Chave Google Gemini salva e sincronizada na sua conta!' : 'Chave Gemini removida (usando motor analítico local).', 'info');
    }

    sendAiChatInput() {
        const inp = document.getElementById('ai-chat-input');
        const q = (inp?.value || '').trim();
        if (!q) return;
        inp.value = '';
        this.askNexusAi(q);
    }

    async askNexusAi(question) {
        this.appendAiChatMessage('user', question);
        const btn = document.getElementById('btn-ai-chat-send');
        if (btn) {
            btn.disabled = true;
            btn.textContent = 'Analisando...';
        }

        const analysis = aiAdvisor.analyzeFinances(state.data);
        const apiKey = (state.data.config.geminiApiKey || '').trim();

        try {
            if (apiKey) {
                const context = aiAdvisor.buildAiPromptContext(state.data, analysis);
                const res = await fetch('/api/ai-advisor', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ question, context, apiKey })
                });
                const json = await res.json().catch(() => null);
                if (json && json.ok && json.resposta) {
                    this.appendAiChatMessage('assistant', json.resposta, `Google ${json.model || 'Gemini'}`);
                    return;
                }
            }
            // Motor Analítico Local Instantâneo
            const localReply = aiAdvisor.answerLocalQuestion(question, state.data, analysis);
            this.appendAiChatMessage('assistant', localReply, 'Motor Analítico Nexus');
        } catch (_) {
            const localReply = aiAdvisor.answerLocalQuestion(question, state.data, analysis);
            this.appendAiChatMessage('assistant', localReply, 'Motor Analítico Nexus');
        } finally {
            if (btn) {
                btn.disabled = false;
                btn.textContent = 'Perguntar';
            }
        }
    }
}

export const app = new NexusApp();
window.app = app;
