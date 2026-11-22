/**
 * NEXUS FINANCE | AI FINANCIAL ADVISOR & INSIGHTS ENGINE (aiAdvisor.js)
 * Motor autônomo de inteligência financeira: análise de orçamentos por categoria,
 * velocidade de gastos (burn rate), radar de risco futuro (6 meses), exposição a rateios
 * de terceiros, score de saúde financeira (0-100) e consultor conversacional (Local + Gemini AI).
 */

import { calcEngine, valorMeu, getRateio, isFixoNatureza } from './calculations.js';
import { localMonth, offsetMonth, escapeHtml } from './utils.js';
import { parseCurrencyNumber } from './notificationParser.js';

export const DEFAULT_CATEGORY_BUDGETS = {
    'Alimentação': 1200,
    'Moradia': 2000,
    'Transporte': 600,
    'Saúde': 500,
    'Lazer': 500,
    'Educação': 400,
    'Outros': 600
};

function fmtBRL(val) {
    return (Number(val) || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

function getDaysInMonth(mesStr) {
    const [y, m] = mesStr.split('-').map(Number);
    return new Date(y, m, 0).getDate();
}

export const aiAdvisor = {
    getBudgets(config = {}) {
        return {
            ...DEFAULT_CATEGORY_BUDGETS,
            ...(config.orcamentosCategorias && typeof config.orcamentosCategorias === 'object' ? config.orcamentosCategorias : {})
        };
    },

    /**
     * Executa uma varredura 360° nos dados do usuário para o mês selecionado e próximos 6 meses.
     */
    analyzeFinances(data) {
        const mesAtual = data.config?.mesAtual || localMonth();
        const budgets = this.getBudgets(data.config);

        const despRes = calcEngine.filtrarDespesas(data.despesas || [], mesAtual, 'ALL', 'ALL', 'ALL');
        const recRes = calcEngine.filtrarReceitas(data.receitas || [], mesAtual, 'ALL');
        const fixoVar = calcEngine.calcFixoVsVariavel(data.despesas || [], mesAtual);
        const catRes = calcEngine.calcGastosPorCategoria(data.despesas || [], mesAtual);
        const invRes = calcEngine.calcInvestimentos(data.investimentos || [], data.config || {});
        const contasRes = calcEngine.calcContasSaldos(data.contas || [], data.receitas || [], data.despesas || [], mesAtual, data.cartoes || []);

        const receitaMes = recRes.totalReceitas || 0;
        const gastoMeuMes = despRes.totalGeral || 0;
        const saldoLivreMes = receitaMes - gastoMeuMes;
        const comprometimentoRenda = receitaMes > 0 ? (gastoMeuMes / receitaMes) * 100 : null;

        // 1. Análise de Categorias vs. Orçamento (considerando apenas a parte "Meu")
        const mapMaiorItemPorCat = {};
        despRes.itens.forEach(item => {
            const cat = item.cat || 'Outros';
            const meu = valorMeu(item, item.incidencia.valor);
            if (meu <= 0) return;
            if (!mapMaiorItemPorCat[cat] || meu > mapMaiorItemPorCat[cat].valor) {
                mapMaiorItemPorCat[cat] = { desc: item.desc, valor: meu };
            }
        });

        const allCats = new Set([...Object.keys(budgets), ...Object.keys(catRes.catMap || {})]);
        const categoriasStatus = [];
        let totalOrcamentoConfigurado = 0;

        allCats.forEach(cat => {
            const gasto = (catRes.catMap && catRes.catMap[cat]) || 0;
            const meta = Number(budgets[cat]) || 0;
            if (meta > 0) totalOrcamentoConfigurado += meta;
            if (gasto <= 0 && meta <= 0) return;

            const pct = meta > 0 ? (gasto / meta) * 100 : 0;
            let status = 'ok';
            if (meta > 0 && pct >= 100) status = 'estourado';
            else if (meta > 0 && pct >= 80) status = 'alerta';

            categoriasStatus.push({
                categoria: cat,
                gasto: parseFloat(gasto.toFixed(2)),
                orcamento: meta,
                pct: parseFloat(pct.toFixed(1)),
                excesso: meta > 0 && gasto > meta ? parseFloat((gasto - meta).toFixed(2)) : 0,
                restante: meta > 0 ? parseFloat(Math.max(0, meta - gasto).toFixed(2)) : 0,
                status,
                maiorItem: mapMaiorItemPorCat[cat] || null
            });
        });

        categoriasStatus.sort((a, b) => b.pct - a.pct || b.gasto - a.gasto);

        // 2. Velocidade de Gasto (Burn Rate) no mês corrente
        const mesHoje = localMonth();
        const diasTotaisMes = getDaysInMonth(mesAtual);
        const isCurrentRealMonth = mesAtual === mesHoje;
        const diaAtual = isCurrentRealMonth ? Math.max(1, new Date().getDate()) : diasTotaisMes;
        const pctMesDecorrido = (diaAtual / diasTotaisMes) * 100;

        // Gastos variáveis não-parcelados (gastos do dia a dia do mês)
        let gastoVariavelDiaADia = 0;
        despRes.itens.forEach(item => {
            if (!isFixoNatureza(item.natureza) && !(item.tipo === 'Parcelado' && item.parcelas > 1)) {
                gastoVariavelDiaADia += valorMeu(item, item.incidencia.valor);
            }
        });

        const mediaDiariaVariavel = gastoVariavelDiaADia / diaAtual;
        const projecaoVariavelFimMes = isCurrentRealMonth
            ? parseFloat((mediaDiariaVariavel * diasTotaisMes).toFixed(2))
            : parseFloat(gastoVariavelDiaADia.toFixed(2));

        // Compara com o mês anterior
        const mesAnterior = offsetMonth(mesAtual, -1);
        const despMesAnt = calcEngine.filtrarDespesas(data.despesas || [], mesAnterior, 'ALL', 'ALL', 'ALL');
        const variacaoVsMesAnteriorPct = despMesAnt.totalGeral > 0
            ? ((gastoMeuMes - despMesAnt.totalGeral) / despMesAnt.totalGeral) * 100
            : null;

        // 3. Rateios de Terceiros no Mês (exposição de caixa até o reembolso)
        const terceiros = [];
        let totalTerceiros = 0;
        for (const [dono, val] of Object.entries(despRes.totalPorDono || {})) {
            if (dono !== 'meu' && val > 0.01) {
                terceiros.push({ nome: dono, valor: parseFloat(val.toFixed(2)) });
                totalTerceiros += val;
            }
        }
        terceiros.sort((a, b) => b.valor - a.valor);
        const totalBrutoMes = gastoMeuMes + totalTerceiros;

        // 4. Radar de Risco Futuro (Próximos 6 Meses) e Parcelas Terminando
        const projecaoFutura = [];
        let mesPico = null;
        for (let i = 1; i <= 6; i++) {
            const mFut = offsetMonth(mesAtual, i);
            const rFut = calcEngine.filtrarDespesas(data.despesas || [], mFut, 'ALL', 'ALL', 'ALL');
            const itemFut = {
                mes: mFut,
                mesNome: calcEngine.formatMesNome(mFut),
                comprometido: parseFloat(rFut.totalGeral.toFixed(2)),
                fixo: parseFloat(rFut.totalFixo.toFixed(2)),
                parcelado: parseFloat(rFut.totalParcelado.toFixed(2))
            };
            projecaoFutura.push(itemFut);
            if (!mesPico || itemFut.comprometido > mesPico.comprometido) {
                mesPico = itemFut;
            }
        }

        // Parcelas que estão na última ou penúltima cobrança neste mês (alívio de caixa próximo!)
        const parcelasTerminando = [];
        despRes.itens.forEach(item => {
            if (item.tipo === 'Parcelado' && item.parcelas > 1) {
                const restam = item.parcelas - item.incidencia.numeroParcela;
                const meuVal = valorMeu(item, item.incidencia.valor);
                if (restam === 0 && meuVal > 0) {
                    parcelasTerminando.push({ desc: item.desc, valor: meuVal, status: 'Última parcela neste mês!' });
                } else if (restam === 1 && meuVal > 0) {
                    parcelasTerminando.push({ desc: item.desc, valor: meuVal, status: 'Termina no mês que vem' });
                }
            }
        });
        const alivioMensalImediato = parcelasTerminando
            .filter(p => p.status.includes('Última'))
            .reduce((acc, p) => acc + p.valor, 0);

        // 5. Uso de Limite dos Cartões
        const cartoesStatus = (data.cartoes || []).map(card => {
            let faturaBruta = 0;
            (data.despesas || []).forEach(d => {
                if (d.cartaoId !== card.id) return;
                const inc = calcEngine.getIncidenciaDespesaNoMes(d, mesAtual);
                if (inc && inc.ativa) faturaBruta += inc.valor;
            });
            const limite = Number(card.limite) || 0;
            const pctLimite = limite > 0 ? (faturaBruta / limite) * 100 : 0;
            return {
                id: card.id,
                nome: card.nome,
                faturaBruta: parseFloat(faturaBruta.toFixed(2)),
                limite,
                pctLimite: parseFloat(pctLimite.toFixed(1))
            };
        }).sort((a, b) => b.pctLimite - a.pctLimite);

        // 6. Score de Saúde Financeira (0 a 100)
        let score = 82;
        if (comprometimentoRenda !== null) {
            if (comprometimentoRenda > 100) score -= 30;
            else if (comprometimentoRenda > 85) score -= 18;
            else if (comprometimentoRenda > 70) score -= 8;
            else if (comprometimentoRenda <= 55) score += 10;
        }
        const estouradas = categoriasStatus.filter(c => c.status === 'estourado');
        const emAlerta = categoriasStatus.filter(c => c.status === 'alerta');
        score -= Math.min(25, estouradas.length * 9 + emAlerta.length * 3);

        if (fixoVar.pctFixo > 70) score -= 8;
        if (invRes.totalInvestido > gastoMeuMes * 3 && gastoMeuMes > 0) score += 8;
        if (cartoesStatus.some(c => c.pctLimite > 85)) score -= 6;
        score = Math.max(15, Math.min(100, Math.round(score)));

        let nivelSaude = 'Saudável';
        if (score >= 85) nivelSaude = 'Excelente';
        else if (score >= 68) nivelSaude = 'Saudável';
        else if (score >= 50) nivelSaude = 'Atenção';
        else nivelSaude = 'Crítico';

        // 7. Construção dos Cards de Insights Automáticos
        const insights = [];

        // Insight A: Categorias Estouradas
        estouradas.forEach(c => {
            const vilaoTxt = c.maiorItem ? ` Maior impacto: "${c.maiorItem.desc}" (${fmtBRL(c.maiorItem.valor)}).` : '';
            insights.push({
                tipo: 'danger',
                icone: 'alert-triangle',
                titulo: `Orçamento Estourado em ${c.categoria} (${c.pct.toFixed(0)}%)`,
                descricao: `Seus gastos próprios em ${c.categoria} atingiram ${fmtBRL(c.gasto)} contra o teto de ${fmtBRL(c.orcamento)} (+${fmtBRL(c.excesso)} acima da meta).${vilaoTxt}`
            });
        });

        // Insight B: Categorias em Alerta (80% a 99%)
        emAlerta.forEach(c => {
            insights.push({
                tipo: 'warn',
                icone: 'info',
                titulo: `Atenção ao Teto de ${c.categoria} (${c.pct.toFixed(0)}%)`,
                descricao: `Você já consumiu ${fmtBRL(c.gasto)} de ${fmtBRL(c.orcamento)}. Restam apenas ${fmtBRL(c.restante)} de margem nesta categoria no mês.`
            });
        });

        // Insight C: Balanço contra Receita (ou falta de Receita cadastrada)
        if (receitaMes === 0 && gastoMeuMes > 0) {
            insights.push({
                tipo: 'warn',
                icone: 'trending-up',
                titulo: `Receitas de ${calcEngine.formatMesNome(mesAtual)} não lançadas`,
                descricao: `Você tem ${fmtBRL(gastoMeuMes)} em despesas próprias neste mês, mas nenhuma receita registrada na aba "Receitas". Cadastre seu salário/entradas para calibrar o índice de comprometimento.`
            });
        } else if (comprometimentoRenda !== null) {
            if (comprometimentoRenda > 90) {
                insights.push({
                    tipo: 'danger',
                    icone: 'alert-triangle',
                    titulo: `Risco de Fluxo de Caixa: ${comprometimentoRenda.toFixed(1)}% da Renda Comprometida`,
                    descricao: `Suas saídas próprias (${fmtBRL(gastoMeuMes)}) estão consumindo quase toda a receita do mês (${fmtBRL(receitaMes)}). Sobra projetada: ${fmtBRL(saldoLivreMes)}.`
                });
            } else if (comprometimentoRenda <= 65 && gastoMeuMes > 0) {
                insights.push({
                    tipo: 'success',
                    icone: 'check-circle',
                    titulo: `Margem Positiva: Sobra de ${fmtBRL(saldoLivreMes)} no Mês`,
                    descricao: `Seus custos próprios consomem apenas ${comprometimentoRenda.toFixed(1)}% da renda deste mês, liberando ${fmtBRL(saldoLivreMes)} para aportes ou reserva.`
                });
            }
        }

        // Insight D: Exposição a Rateios de Terceiros (Rafael, Embraer, etc.)
        if (totalTerceiros > 0) {
            const listaNomes = terceiros.slice(0, 3).map(t => `${t.nome} (${fmtBRL(t.valor)})`).join(', ');
            const pctBruto = totalBrutoMes > 0 ? ((totalTerceiros / totalBrutoMes) * 100).toFixed(0) : 0;
            insights.push({
                tipo: 'info',
                icone: 'users',
                titulo: `Reembolso de Terceiros: ${fmtBRL(totalTerceiros)} (${pctBruto}% das saídas brutas)`,
                descricao: `Suas faturas/contas incluem ${fmtBRL(totalTerceiros)} pagos para terceiros: ${listaNomes}. Garanta esses reembolsos antes do vencimento das faturas.`
            });
        }

        // Insight E: Velocidade de Gasto (Burn Rate) ou Variação contra Mês Anterior
        if (isCurrentRealMonth && diaAtual >= 3 && projecaoVariavelFimMes > gastoVariavelDiaADia * 1.15 && gastoVariavelDiaADia > 150) {
            insights.push({
                tipo: 'info',
                icone: 'clock',
                titulo: `Ritmo Diário (Burn Rate): ${fmtBRL(mediaDiariaVariavel)}/dia em Gastos Variáveis`,
                descricao: `No dia ${diaAtual}/${diasTotaisMes} (${pctMesDecorrido.toFixed(0)}% do mês), seus gastos variáveis avulsos somam ${fmtBRL(gastoVariavelDiaADia)}. Mantendo este ritmo, fecharão o mês em ~${fmtBRL(projecaoVariavelFimMes)}.`
            });
        }

        // Insight F: Alívio de Parcelas Terminando
        if (parcelasTerminando.length > 0) {
            const nomes = parcelasTerminando.slice(0, 3).map(p => `"${p.desc}" (${fmtBRL(p.valor)})`).join(', ');
            insights.push({
                tipo: 'success',
                icone: 'repeat',
                titulo: `Fôlego à Vista: ${parcelasTerminando.length} Parcelamento(s) na Reta Final`,
                descricao: `Itens encerrando ciclo agora ou no próximo mês: ${nomes}.${alivioMensalImediato > 0 ? ` Isso libera ${fmtBRL(alivioMensalImediato)}/mês já na próxima fatura!` : ''}`
            });
        }

        // Insight G: Radar dos Próximos 6 Meses
        const proxMes = projecaoFutura[0];
        if (proxMes && proxMes.comprometido > 0) {
            const pisoFuturoPct = totalOrcamentoConfigurado > 0
                ? ((proxMes.comprometido / totalOrcamentoConfigurado) * 100).toFixed(0)
                : null;
            insights.push({
                tipo: proxMes.comprometido > gastoMeuMes * 0.85 ? 'warn' : 'info',
                icone: 'calendar-clock',
                titulo: `Previsão ${proxMes.mesNome}: ${fmtBRL(proxMes.comprometido)} já contratados`,
                descricao: `Você já começa ${proxMes.mesNome} com ${fmtBRL(proxMes.fixo)} em custos fixos e ${fmtBRL(proxMes.parcelado)} em parcelas (${fmtBRL(proxMes.comprometido)} antes de novos gastos variáveis)${pisoFuturoPct ? `, equivalente a ${pisoFuturoPct}% do seu orçamento total.` : '.'}`
            });
        }

        return {
            mesAtual,
            mesNome: calcEngine.formatMesNome(mesAtual),
            score,
            nivelSaude,
            receitaMes,
            gastoMeuMes,
            totalTerceiros,
            totalBrutoMes,
            saldoLivreMes,
            comprometimentoRenda,
            totalOrcamentoConfigurado,
            fixoVar,
            categoriasStatus,
            burnRate: {
                diaAtual,
                diasTotaisMes,
                mediaDiariaVariavel,
                gastoVariavelDiaADia,
                projecaoVariavelFimMes,
                variacaoVsMesAnteriorPct
            },
            terceiros,
            projecaoFutura,
            mesPico,
            parcelasTerminando,
            alivioMensalImediato,
            cartoesStatus,
            patrimonioInvestido: invRes.totalInvestido,
            saldoContas: contasRes.somaSaldosContas,
            insights
        };
    },

    /**
     * Gera o contexto estruturado para o agente Gemini AI responder com precisão matemática.
     */
    buildAiPromptContext(data, analysis = null) {
        const a = analysis || this.analyzeFinances(data);
        const topDespesas = calcEngine.filtrarDespesas(data.despesas || [], a.mesAtual, 'ALL', 'ALL', 'ALL')
            .itens
            .map(i => ({
                desc: i.desc,
                cat: i.cat,
                meuValor: parseFloat(valorMeu(i, i.incidencia.valor).toFixed(2)),
                valorBruto: parseFloat(i.incidencia.valor.toFixed(2)),
                parcela: i.tipo === 'Parcelado' && i.parcelas > 1 ? `${i.incidencia.numeroParcela}/${i.parcelas}` : 'À vista/Fixo',
                natureza: i.natureza,
                rateio: getRateio(i)
            }))
            .sort((x, y) => y.meuValor - x.meuValor)
            .slice(0, 18);

        return {
            mesReferencia: a.mesNome,
            scoreSaude: `${a.score}/100 (${a.nivelSaude})`,
            resumoMes: {
                receitaTotal: a.receitaMes,
                gastoProprioMeu: a.gastoMeuMes,
                gastoTerceirosRateio: a.totalTerceiros,
                faturaSaidaBrutaTotal: a.totalBrutoMes,
                sobraLiquidaMes: a.saldoLivreMes,
                orcamentoTotalCategorias: a.totalOrcamentoConfigurado,
                custosFixosMeu: a.fixoVar.fixo,
                custosVariaveisMeu: a.fixoVar.variavel
            },
            orcamentosPorCategoria: a.categoriasStatus,
            reembolsosTerceiros: a.terceiros,
            cartoesDeCredito: a.cartoesStatus,
            projecaoProximos6Meses: a.projecaoFutura,
            parcelasTerminandoEmBreve: a.parcelasTerminando,
            maioresDespesasDoMes: topDespesas,
            patrimonio: {
                saldoEmContas: a.saldoContas,
                totalInvestido: a.patrimonioInvestido
            }
        };
    },

    /**
     * Responde perguntas imediatamente usando o motor analítico local (e serve como fallback instantâneo).
     */
    answerLocalQuestion(question, data, analysis = null) {
        const a = analysis || this.analyzeFinances(data);
        const q = String(question || '').toLowerCase().trim();

        // 1. Simulação de compra ("posso comprar / parcelar R$ X em Yx?")
        const mSim = q.match(/(?:comprar|parcelar|gastar|simul\w*|valor|de)\s*(?:algo\s+de\s+|um[a]?\s+\w+\s+de\s+)?r?\$?\s*(\d{1,3}(?:\.\d{3})*(?:,\d{1,2})?|\d+(?:[.,]\d{1,2})?)/i);
        if (mSim && /\b(posso|compensa|impacto|simul|parcel|compr)\b/i.test(q)) {
            const val = parseCurrencyNumber(mSim[1]);
            const mParc = q.match(/\b(\d{1,2})\s*x\b/i) || q.match(/(\d{1,2})\s*parcelas?/i);
            const parcelas = mParc ? Math.max(1, parseInt(mParc[1], 10)) : 1;
            const valParcela = val / parcelas;
            const prox = a.projecaoFutura[0] || { mesNome: 'próximo mês', comprometido: 0 };
            const baseRenda = a.receitaMes > 0 ? a.receitaMes : a.totalOrcamentoConfigurado;
            const novoComprometidoProx = prox.comprometido + valParcela;
            const pctProx = baseRenda > 0 ? ((novoComprometidoProx / baseRenda) * 100).toFixed(1) : null;

            let veredito = '🟢 **Compra Viável:** ';
            if (a.categoriasStatus.some(c => c.status === 'estourado') || (pctProx && Number(pctProx) > 75)) {
                veredito = '🟡 **Cautela Recomendada:** ';
            }
            if ((a.receitaMes > 0 && a.saldoLivreMes < valParcela) || (pctProx && Number(pctProx) > 90)) {
                veredito = '🔴 **Alto Risco Orçamentário:** ';
            }

            return [
                `${veredito}Simulação para compra de **${fmtBRL(val)}** em **${parcelas}x de ${fmtBRL(valParcela)}**:`,
                `- **Impacto Mensal:** +${fmtBRL(valParcela)}/mês durante ${parcelas} ${parcelas > 1 ? 'meses' : 'mês'}.`,
                `- **Comprometimento em ${prox.mesNome}:** seus gastos já contratados (fixos + parcelas) subiriam de **${fmtBRL(prox.comprometido)}** para **${fmtBRL(novoComprometidoProx)}**${pctProx ? ` (${pctProx}% da sua referência mensal)` : ''}.`,
                a.alivioMensalImediato > 0
                    ? `- 💡 **Ponto Positivo:** Você tem **${fmtBRL(a.alivioMensalImediato)}/mês** em parcelas que estão fazendo a última cobrança neste mês, o que ajuda a absorver parte dessa nova parcela.`
                    : `- 💡 **Recomendação:** Se puder aguardar o encerramento das parcelas atuais (${fmtBRL(prox.parcelado)}/mês contratados em ${prox.mesNome}), seu fluxo ficará mais folgado.`
            ].join('\n');
        }

        // 2. Perguntas sobre Rateio / Rafael / Terceiros
        if (/\b(rafael|rateio|terceiro|deve|reembolso|embraer|bruno|divis[ãa]o)\b/i.test(q)) {
            if (a.terceiros.length === 0) {
                return `Em **${a.mesNome}**, não há valores pendentes de terceiros registrados nos rateios.`;
            }
            const linhas = a.terceiros.map(t => `- **${t.nome}:** ${fmtBRL(t.valor)}`);
            return [
                `🤝 **Resumo de Rateios a Receber em ${a.mesNome} (Total: ${fmtBRL(a.totalTerceiros)}):**`,
                ...linhas,
                `\nSuas saídas brutas totais somam **${fmtBRL(a.totalBrutoMes)}**, sendo **${fmtBRL(a.gastoMeuMes)}** a sua parte real (\`Meu\`) e **${fmtBRL(a.totalTerceiros)}** de terceiros.`
            ].join('\n');
        }

        // 3. Perguntas sobre Economizar / Categorias / Estouro
        if (/\b(economizar|cortar|categoria|estour|or[çc]amento|gastando\s+muito|vil[ãa]o|maiores\s+gastos)\b/i.test(q)) {
            const top3Cats = [...a.categoriasStatus].sort((x, y) => y.gasto - x.gasto).slice(0, 3);
            const linhasCat = top3Cats.map(c =>
                `- **${c.categoria}:** ${fmtBRL(c.gasto)} (Meta: ${fmtBRL(c.orcamento)} • **${c.pct}%**)${c.maiorItem ? ` — Maior item: *${c.maiorItem.desc}* (${fmtBRL(c.maiorItem.valor)})` : ''}`
            );
            return [
                `🎯 **Análise de Categorias & Oportunidades de Economia (${a.mesNome}):**`,
                ...linhasCat,
                a.categoriasStatus.some(c => c.excesso > 0)
                    ? `\n⚠️ **Onde agir agora:** Reduzindo o excesso das categorias estouradas, você economiza imediatamente **${fmtBRL(a.categoriasStatus.reduce((s, c) => s + c.excesso, 0))}** no mês.`
                    : `\n✅ Todas as suas categorias estão dentro do orçamento configurado (${fmtBRL(a.totalOrcamentoConfigurado)} de teto total).`
            ].join('\n');
        }

        // 4. Perguntas sobre Futuro / Próximos Meses / Parcelas
        if (/\b(futuro|pr[óo]ximos?\s+mes|previs[ãa]o|fatura|parcela|acaba|termina)\b/i.test(q)) {
            const linhasFut = a.projecaoFutura.slice(0, 4).map(f =>
                `- **${f.mesNome}:** ${fmtBRL(f.comprometido)} contratados (${fmtBRL(f.fixo)} fixos + ${fmtBRL(f.parcelado)} parcelas)`
            );
            return [
                `🔮 **Radar de Comprometimento Futuro (Fixos + Parcelas já contratadas):**`,
                ...linhasFut,
                a.parcelasTerminando.length > 0
                    ? `\n🎉 **Parcelas terminando:** ${a.parcelasTerminando.map(p => `*${p.desc}* (${fmtBRL(p.valor)} - ${p.status})`).join(', ')}.`
                    : `\nNenhuma compra parcelada encerra ciclo neste mês.`
            ].join('\n');
        }

        // 5. Diagnóstico Geral Completo do Mês (padrão)
        const topCats = [...a.categoriasStatus].sort((x, y) => y.gasto - x.gasto).slice(0, 3);
        return [
            `✨ **Diagnóstico Executivo Nexus AI — ${a.mesNome} (Score: ${a.score}/100 - ${a.nivelSaude})**`,
            `- **Seus Gastos Próprios (\`Meu\`):** **${fmtBRL(a.gastoMeuMes)}** (${fmtBRL(a.fixoVar.fixo)} fixos / ${fmtBRL(a.fixoVar.variavel)} variáveis).`,
            `- **A Receber de Terceiros (Rateios):** **${fmtBRL(a.totalTerceiros)}**${a.terceiros.length ? ` (${a.terceiros.map(t => `${t.nome}: ${fmtBRL(t.valor)}`).join(', ')})` : ''}.`,
            `- **Top 3 Categorias do Mês:** ${topCats.map(c => `${c.categoria} (${fmtBRL(c.gasto)} / ${c.pct}% da meta)`).join(' • ') || 'Sem gastos registrados'}.`,
            `- **Piso Contratado p/ ${a.projecaoFutura[0]?.mesNome || 'Mês Seguinte'}:** **${fmtBRL(a.projecaoFutura[0]?.comprometido || 0)}** (fixos + parcelas já existentes).`,
            a.alivioMensalImediato > 0
                ? `- 💡 **Destaque Positivo:** Você libera **${fmtBRL(a.alivioMensalImediato)}/mês** a partir da próxima fatura com parcelas que se encerram neste mês!`
                : `- 💡 **Dica do Agente:** Mantenha os gastos variáveis do dia a dia abaixo de **${fmtBRL(Math.max(0, a.totalOrcamentoConfigurado - a.gastoMeuMes))}** até o fim do mês para fechar dentro de 100% das metas.`
        ].join('\n');
    }
};
