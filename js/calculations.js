/**
 * NEXUS FINANCE | FINANCIAL CALCULATIONS ENGINE (calculations.js) - V3 PRO 360°
 * Motor de cálculos para projeção de faturas futuras, quitação de parcelas,
 * juros compostos, saldo de contas correntes, análise Fixo vs Variável
 * e Motor de Previsibilidade Futura & Simulação Orçamentária (1 a 12 Meses).
 */

import { localMonth, offsetMonth } from './utils.js';

// Natureza é guardada em formatos diferentes ('Fixo', 'Variável', 'fixo_absoluto'...). Normaliza para um só.
export function normalizeNatureza(n) {
    if (n === 'Fixo') return 'fixo_absoluto';
    if (n === 'Variável' || !n) return 'variavel';
    return n;
}

export function isFixoNatureza(n) {
    const v = normalizeNatureza(n);
    return v === 'fixo_absoluto' || v === 'fixo_variavel';
}

// Receitas de benefício (VA/VR/vale) — palavras inteiras, para não casar "Nova", "Vaga", etc.
const REGEX_BENEFICIO = /\b(va|vr|vale)\b/i;
export function isReceitaBeneficio(r) {
    if (r.beneficio === true) return true;
    if (r.beneficio === false) return false;
    return REGEX_BENEFICIO.test(r.desc || '');
}

/** Divisão de custos de uma despesa (compatível com o campo legado `dono`). */
export function getRateio(d) {
    return d.rateio || (d.dono ? { [d.dono]: 100 } : { 'meu': 100 });
}

/** Parcela que cabe ao usuário ("meu") em determinado valor. */
export function valorMeu(d, valor) {
    return valor * ((getRateio(d)['meu'] || 0) / 100);
}

export const calcEngine = {
    getMesesLista() {
        const anoAtual = localMonth().slice(0, 4);
        const lista = [];
        for (let m = 1; m <= 12; m++) {
            lista.push(`${anoAtual}-${String(m).padStart(2, '0')}`);
        }
        return lista;
    },

    formatMesNome(mesStr) {
        const meses = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'];
        const [ano, mes] = mesStr.split('-');
        return `${meses[parseInt(mes, 10) - 1]}/${ano}`;
    },

    getOffsetMonth(baseMonthStr, offset) {
        return offsetMonth(baseMonthStr, offset);
    },

    /**
     * Valor da despesa recorrente em `targetMes`.
     * 'fixo_variavel': valor digitado no mês, ou média dos 3 meses anteriores.
     * Memoizado (Map) para evitar a recursão exponencial.
     */
    _getValorHistorico(despesa, targetMes, memo = new Map()) {
        if (despesa.valoresMensais && despesa.valoresMensais[targetMes] !== undefined) {
            return despesa.valoresMensais[targetMes];
        }
        if (normalizeNatureza(despesa.natureza) === 'fixo_absoluto') return despesa.valorTotal;
        if (memo.has(targetMes)) return memo.get(targetMes);

        const mesCompra = despesa.data.slice(0, 7);
        const [anoC, mesC] = mesCompra.split('-').map(Number);
        const [anoR, mesR] = targetMes.split('-').map(Number);
        const diffMeses = (anoR - anoC) * 12 + (mesR - mesC);

        let result;
        if (diffMeses <= 0) {
            result = despesa.valorTotal;
        } else {
            let sum = 0;
            let count = 0;
            for (let i = 1; i <= 3; i++) {
                if (diffMeses - i >= 0) {
                    sum += this._getValorHistorico(despesa, offsetMonth(targetMes, -i), memo);
                    count++;
                }
            }
            result = count > 0 ? sum / count : despesa.valorTotal;
        }
        memo.set(targetMes, result);
        return result;
    },

    getIncidenciaDespesaNoMes(despesa, mesReferencia, memo = undefined) {
        const mesCompra = despesa.data.slice(0, 7);
        const [anoC, mesC] = mesCompra.split('-').map(Number);
        const [anoR, mesR] = mesReferencia.split('-').map(Number);

        const diffMeses = (anoR - anoC) * 12 + (mesR - mesC);

        if (diffMeses < 0) return null;

        const isParcelado = despesa.tipo === 'Parcelado' && despesa.parcelas > 1;
        const isRecorrente = !isParcelado && isFixoNatureza(despesa.natureza);

        if (isRecorrente) {
            // Recorrência encerrada (dataFim = último mês em que a despesa ainda ocorre)
            if (despesa.dataFim && mesReferencia > despesa.dataFim) return null;
            return {
                ativa: true,
                numeroParcela: diffMeses + 1,
                totalParcelas: 999,
                valor: this._getValorHistorico(despesa, mesReferencia, memo),
                quitadaNoMes: false
            };
        }

        if (despesa.tipo === 'A vista' || despesa.parcelas <= 1) {
            if (diffMeses === 0) {
                return {
                    ativa: true,
                    numeroParcela: 1,
                    totalParcelas: 1,
                    valor: despesa.valorTotal,
                    quitadaNoMes: false
                };
            }
            return null;
        }

        if (diffMeses >= 0 && diffMeses < despesa.parcelas) {
            const numeroParcela = diffMeses + 1;

            let eliminadaPorQuitacao = false;
            if (despesa.quitada && despesa.mesQuitacao) {
                const [anoQ, mesQ] = despesa.mesQuitacao.split('-').map(Number);
                const diffQuitacao = (anoR - anoQ) * 12 + (mesR - mesQ);
                if (diffQuitacao > 0) {
                    eliminadaPorQuitacao = true;
                }
            }

            if (eliminadaPorQuitacao) return null;

            let valParcela = despesa.valorParcela;
            if (despesa.valoresMensais && despesa.valoresMensais[mesReferencia] !== undefined) {
                valParcela = despesa.valoresMensais[mesReferencia];
            }

            return {
                ativa: true,
                numeroParcela: numeroParcela,
                totalParcelas: despesa.parcelas,
                valor: valParcela,
                quitadaNoMes: despesa.quitada && despesa.mesQuitacao === mesReferencia
            };
        }

        return null;
    },

    filtrarDespesas(despesas, mesReferencia, cartaoId = 'ALL', categoria = 'ALL', natureza = 'ALL') {
        const itensFiltrados = [];
        let totalGeral = 0;
        let totalParcelado = 0;
        let totalFixo = 0;
        let totalVariavel = 0;
        const totalPorDono = { 'meu': 0 };

        despesas.forEach(d => {
            const normalizedNatureza = normalizeNatureza(d.natureza);

            if (cartaoId !== 'ALL' && d.cartaoId !== cartaoId) return;
            if (categoria !== 'ALL' && d.cat !== categoria) return;
            if (natureza !== 'ALL' && normalizedNatureza !== natureza) return;

            const inc = this.getIncidenciaDespesaNoMes(d, mesReferencia);
            if (inc && inc.ativa) {
                itensFiltrados.push({
                    ...d,
                    natureza: normalizedNatureza,
                    incidencia: inc
                });

                const rateio = getRateio(d);
                for (const rDono in rateio) {
                    if (!totalPorDono[rDono]) totalPorDono[rDono] = 0;
                    totalPorDono[rDono] += inc.valor * (rateio[rDono] / 100);
                }

                const meu = valorMeu(d, inc.valor);

                totalGeral += meu;
                if (d.tipo === 'Parcelado' && d.parcelas > 1) {
                    totalParcelado += meu;
                }
                if (isFixoNatureza(normalizedNatureza)) {
                    totalFixo += meu;
                } else {
                    totalVariavel += meu;
                }
            }
        });

        return {
            itens: itensFiltrados,
            totalGeral,
            totalParcelado,
            totalFixo,
            totalVariavel,
            totalPorDono
        };
    },

    filtrarReceitas(receitas, mesReferencia, contaId = 'ALL') {
        const itens = [];
        let totalReceitas = 0;
        let totalFixo = 0;
        let totalVariavel = 0;

        receitas.forEach(r => {
            if (r.data.slice(0, 7) !== mesReferencia) return;
            if (contaId !== 'ALL' && r.contaId !== contaId) return;

            itens.push(r);
            totalReceitas += r.valor;
            if (r.fixo) totalFixo += r.valor;
            else totalVariavel += r.valor;
        });

        return { itens, totalReceitas, totalFixo, totalVariavel };
    },

    /**
     * Saldo por conta e patrimônio líquido.
     * `cartoes` (opcional) permite ignorar despesas "órfãs" (origem excluída) no cálculo de faturas.
     */
    calcContasSaldos(contas, receitas, despesas, mesAtual, cartoes = null) {
        let saldoTotalAcumulado = 0;
        let somaSaldosContas = 0;
        const contasDetalhes = [];

        const somarDespesa = (d, aoSomar) => {
            const mesCompra = d.data.slice(0, 7);
            if (mesCompra > mesAtual) return;
            const [anoC, mesC] = mesCompra.split('-').map(Number);
            const [anoA, mesA] = mesAtual.split('-').map(Number);
            const diffMeses = (anoA - anoC) * 12 + (mesA - mesC);
            const memo = new Map();

            for (let i = 0; i <= diffMeses; i++) {
                const loopMes = offsetMonth(mesCompra, i);
                const inc = this.getIncidenciaDespesaNoMes(d, loopMes, memo);
                if (inc && inc.ativa) aoSomar(valorMeu(d, inc.valor), i === diffMeses);
            }
        };

        contas.forEach(conta => {
            let somaEntradas = 0;
            let entradasMes = 0;
            receitas.forEach(r => {
                if (r.contaId === conta.id) {
                    if (r.data.slice(0, 7) <= mesAtual) somaEntradas += r.valor;
                    if (r.data.slice(0, 7) === mesAtual) entradasMes += r.valor;
                }
            });

            let somaSaidas = 0;
            let saidasMes = 0;
            despesas.forEach(d => {
                if (d.cartaoId === conta.id) {
                    somarDespesa(d, (valor, ehMesAtual) => {
                        somaSaidas += valor;
                        if (ehMesAtual) saidasMes += valor;
                    });
                }
            });

            const saldoAtual = (conta.saldoInicial || 0) + somaEntradas - somaSaidas;
            saldoTotalAcumulado += saldoAtual;
            somaSaldosContas += saldoAtual;

            contasDetalhes.push({
                ...conta,
                somaEntradas,
                somaSaidas,
                entradasMes,
                saidasMes,
                saldoAtual
            });
        });

        let faturasAcumuladas = 0;
        despesas.forEach(d => {
            const isConta = contas.some(c => c.id === d.cartaoId);
            if (isConta) return;
            // Despesa órfã (cartão/conta excluído): não entra no patrimônio
            if (cartoes && !cartoes.some(c => c.id === d.cartaoId)) return;
            somarDespesa(d, (valor) => { faturasAcumuladas += valor; });
        });

        saldoTotalAcumulado -= faturasAcumuladas;

        return {
            saldoTotalAcumulado,      // saldo das contas menos faturas de cartão acumuladas
            somaSaldosContas,         // dinheiro efetivamente nas contas
            faturasAcumuladas,
            contasDetalhes
        };
    },

    calcFixoVsVariavel(despesas, mesReferencia) {
        const res = this.filtrarDespesas(despesas, mesReferencia, 'ALL', 'ALL', 'ALL');
        const total = res.totalGeral || 0;
        const fixo = res.totalFixo || 0;
        const variavel = res.totalVariavel || 0;

        const pctFixo = total > 0 ? (fixo / total) * 100 : 0;
        const pctVariavel = total > 0 ? (variavel / total) * 100 : 0;

        return {
            total,
            fixo,
            variavel,
            pctFixo,
            pctVariavel,
            itensFixos: res.itens.filter(i => isFixoNatureza(i.natureza)),
            itensVariaveis: res.itens.filter(i => !isFixoNatureza(i.natureza))
        };
    },

    calcProjecaoFaturas(despesas, cartoes, mesAtual) {
        const meses = [];
        for (let i = 0; i < 12; i++) {
            meses.push(offsetMonth(mesAtual, i));
        }

        const labels = meses.map(m => this.formatMesNome(m));
        const datasets = [];

        cartoes.forEach(card => {
            const dataValores = meses.map(mes => {
                const result = this.filtrarDespesas(despesas, mes, card.id, 'ALL');
                return parseFloat(result.totalGeral.toFixed(2));
            });

            const somaTotal = dataValores.reduce((a, b) => a + b, 0);
            if (somaTotal > 0) {
                const colorMap = {
                    purple: '#8b5cf6',
                    blue: '#3b82f6',
                    orange: '#f97316',
                    red: '#ef4444',
                    emerald: '#10b981',
                    black: '#64748b'
                };
                datasets.push({
                    label: card.nome,
                    data: dataValores,
                    backgroundColor: colorMap[card.cor] || '#3b82f6',
                    borderRadius: 6
                });
            }
        });

        return { labels, datasets, meses };
    },

    /** Gastos por categoria — considera o rateio (apenas a parte do usuário), igual aos KPIs. */
    calcGastosPorCategoria(despesas, mesReferencia) {
        const catMap = {};
        despesas.forEach(d => {
            const inc = this.getIncidenciaDespesaNoMes(d, mesReferencia);
            if (inc && inc.ativa) {
                const meu = valorMeu(d, inc.valor);
                if (meu > 0) {
                    const cat = d.cat || 'Outros';
                    catMap[cat] = (catMap[cat] || 0) + meu;
                }
            }
        });

        const labels = Object.keys(catMap);
        const data = Object.values(catMap).map(v => parseFloat(v.toFixed(2)));
        const total = data.reduce((a, b) => a + b, 0);

        return { labels, data, total, catMap };
    },

    calcInvestimentos(investimentos, config) {
        let totalInvestido = 0;
        let rendimentoMensalTotal = 0;
        const taxaPadrao = Number.isFinite(parseFloat(config.simTaxa)) ? parseFloat(config.simTaxa) : 0.85;

        investimentos.forEach(inv => {
            totalInvestido += inv.valor;
            const taxa = Number.isFinite(inv.taxa) ? inv.taxa : taxaPadrao; // 0% é um valor válido
            rendimentoMensalTotal += inv.valor * (taxa / 100);
        });

        const taxaMediaPonderada = totalInvestido > 0 ? (rendimentoMensalTotal / totalInvestido) * 100 : taxaPadrao;

        const aporteMensal = parseFloat(config.simAporte) || 0;
        const r = taxaMediaPonderada / 100;

        const projecaoAnos = [1, 2, 3, 4, 5];
        const projecaoValores = [];
        const projecaoLabels = projecaoAnos.map(a => `${a} Ano${a > 1 ? 's' : ''}`);

        projecaoAnos.forEach(ano => {
            const meses = ano * 12;
            let montante = totalInvestido * Math.pow(1 + r, meses);
            if (r > 0 && aporteMensal > 0) {
                montante += aporteMensal * ((Math.pow(1 + r, meses) - 1) / r);
            } else if (aporteMensal > 0) {
                montante += aporteMensal * meses;
            }
            projecaoValores.push(parseFloat(montante.toFixed(2)));
        });

        return {
            totalInvestido,
            rendimentoMensalTotal,
            taxaMediaPonderada,
            projecao12m: projecaoValores[0] || totalInvestido,
            chartData: {
                labels: ['Hoje', ...projecaoLabels],
                data: [totalInvestido, ...projecaoValores]
            }
        };
    },

    calcVaVr(beneficios, vavrGastos, mesReferencia) {
        let gastoVA = 0;
        let gastoVR = 0;

        vavrGastos.forEach(g => {
            if (g.data.slice(0, 7) === mesReferencia) {
                if (g.beneficio === 'VA') gastoVA += g.valor;
                else if (g.beneficio === 'VR') gastoVR += g.valor;
            }
        });

        const saldoVA = Math.max(0, beneficios.vaCarga - gastoVA);
        const saldoVR = Math.max(0, beneficios.vrCarga - gastoVR);

        const pctVA = Math.min(100, (gastoVA / beneficios.vaCarga) * 100) || 0;
        const pctVR = Math.min(100, (gastoVR / beneficios.vrCarga) * 100) || 0;

        const diasUteis = parseInt(beneficios.diasUteis) || 22;
        const diasPassados = parseInt(beneficios.diasPassados) || 0;
        const diasRestantes = Math.max(1, diasUteis - diasPassados);

        const recDiarioVA = saldoVA / diasRestantes;
        const recDiarioVR = saldoVR / diasRestantes;

        return {
            gastoVA,
            gastoVR,
            saldoVA,
            saldoVR,
            pctVA,
            pctVR,
            diasRestantes,
            recDiarioVA,
            recDiarioVR,
            totalGasto: gastoVA + gastoVR,
            vavrGastos: vavrGastos.filter(g => g.data.slice(0, 7) === mesReferencia)
        };
    },

    /**
     * ==========================================================================
     * MÓDULO EXECUTIVO DE PREVISIBILIDADE FUTURA & SIMULAÇÃO (V3 PRO)
     * Projeta o saldo líquido esperado para o Mês Seguinte e próximos 12 meses,
     * permitindo simular o impacto de novas compras ou parcelamentos.
     * ==========================================================================
     */
    calcPrevisibilidade(stateData, simParams) {
        const curMonth = stateData.config.mesAtual;
        const simValor = parseFloat(simParams.valor) || 0;
        const simMeses = Math.max(1, parseInt(simParams.meses) || 1);
        const simTipo = simParams.tipo || 'despesa'; // 'despesa' ou 'receita'
        const varEstimado = simParams.estVariavel !== undefined && !isNaN(parseFloat(simParams.estVariavel))
            ? parseFloat(simParams.estVariavel) : 2500.00;

        const invRes = this.calcInvestimentos(stateData.investimentos, stateData.config);
        const rendimentoEst = invRes.rendimentoMensalTotal || 0;

        // Receita fixa mensal esperada (exclui benefícios VA/VR)
        let receitaFixaMensal = 0;
        stateData.receitas.forEach(r => {
            if (isReceitaBeneficio(r)) return;
            if (r.fixo) receitaFixaMensal += r.valor;
        });

        // Compromissos (fixos recorrentes + parcelas) projetados para um mês
        const compromissosDoMes = (mes) => {
            let fixos = 0;
            let parcelas = 0;
            stateData.despesas.forEach(d => {
                const inc = this.getIncidenciaDespesaNoMes(d, mes);
                if (!inc || !inc.ativa) return;
                const meu = valorMeu(d, inc.valor);
                if (meu <= 0) return;
                const isParcelado = d.tipo === 'Parcelado' && d.parcelas > 1;
                if (isParcelado) parcelas += meu;
                else if (isFixoNatureza(d.natureza)) fixos += meu;
            });
            return { fixos, parcelas };
        };

        let totalFixosAcumulados = 0;
        let totalParcelasAcumuladas = 0;
        for (let i = 1; i <= simMeses; i++) {
            const c = compromissosDoMes(offsetMonth(curMonth, i));
            totalFixosAcumulados += c.fixos;
            totalParcelasAcumuladas += c.parcelas;
        }

        const totalReceitaEsperada = receitaFixaMensal + rendimentoEst;
        const gastosFixosEsperados = totalFixosAcumulados / simMeses;
        const parcelasAtivasEsperadas = totalParcelasAcumuladas / simMeses;

        const totalGastosBase = gastosFixosEsperados + parcelasAtivasEsperadas + varEstimado;
        const saldoLivreBase = totalReceitaEsperada - totalGastosBase;
        const pctComprometidoBase = totalReceitaEsperada > 0 ? (totalGastosBase / totalReceitaEsperada) * 100 : 0;

        let totalGastosSimulado = totalGastosBase;
        let totalReceitaSimulada = totalReceitaEsperada;

        if (simTipo === 'despesa') {
            totalGastosSimulado += simValor;
        } else {
            totalReceitaSimulada += simValor;
        }

        const saldoLivreSimulado = totalReceitaSimulada - totalGastosSimulado;
        const diferencaSaldo = saldoLivreSimulado - saldoLivreBase;
        const pctComprometidoSimulado = totalReceitaSimulada > 0 ? (totalGastosSimulado / totalReceitaSimulada) * 100 : 0;

        let semaforo = { status: 'SUCCESS', titulo: '🟢 Confortável & Seguro', desc: `Na média dos próximos ${simMeses} meses, sua capacidade absorve esse compromisso sem afetar o estilo de vida.` };
        if (saldoLivreSimulado < 0) {
            semaforo = { status: 'DANGER', titulo: '🔴 Alerta Vermelho: Déficit Projetado!', desc: `Atenção crítica: Na média, faltarão R$ ${Math.abs(saldoLivreSimulado).toFixed(2)} na sua conta por mês durante esse período!` };
        } else if (totalReceitaSimulada <= 0 || (saldoLivreSimulado / totalReceitaSimulada) < 0.15) {
            const pct = totalReceitaSimulada > 0 ? (saldoLivreSimulado / totalReceitaSimulada * 100).toFixed(1) : '0.0';
            semaforo = { status: 'WARNING', titulo: '🟡 Margem Apertada / Atenção', desc: `Seu saldo livre cairá para apenas ${pct}% da sua renda média.` };
        }

        const projMeses = [];
        const projBaseData = [];
        const projSimData = [];

        for (let i = 1; i <= 12; i++) {
            const mesTarget = offsetMonth(curMonth, i);
            projMeses.push(this.formatMesNome(mesTarget));

            const c = compromissosDoMes(mesTarget);
            const sobraMesBase = (receitaFixaMensal + rendimentoEst) - (varEstimado + c.fixos + c.parcelas);
            projBaseData.push(parseFloat(sobraMesBase.toFixed(2)));

            let sobraMesSim = sobraMesBase;
            if (i <= simMeses) {
                if (simTipo === 'despesa') sobraMesSim -= simValor;
                else sobraMesSim += simValor;
            }
            projSimData.push(parseFloat(sobraMesSim.toFixed(2)));
        }

        return {
            nextMonthNome: `MÉDIA DOS PRÓXIMOS ${simMeses} MESES`,
            receitaEsperada: totalReceitaEsperada,
            gastosFixos: gastosFixosEsperados,
            parcelasAtivas: parcelasAtivasEsperadas,
            variavelEstimado: varEstimado,
            totalGastosBase,
            saldoLivreBase,
            pctComprometidoBase,

            totalGastosSimulado,
            totalReceitaSimulada,
            saldoLivreSimulado,
            diferencaSaldo,
            pctComprometidoSimulado,

            semaforo,
            donosResumo: { 'meu': totalGastosBase },
            projecaoChart: {
                labels: projMeses,
                baseData: projBaseData,
                simData: projSimData
            }
        };
    }
};
