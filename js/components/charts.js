/**
 * NEXUS FINANCE | CHART.JS INTEGRATION (charts.js) - V3 PRO 360°
 * Renderização e atualização dos gráficos analíticos do painel executivo.
 * V3: Gráfico Comparativo de Previsibilidade Mês a Mês (Sem vs Com Nova Parcela).
 * V3.1: Chart.js empacotado (sem CDN), gráficos atualizados "no lugar" e eixos formatados.
 */

import Chart from 'chart.js/auto';
import { calcEngine } from '../calculations.js';

Chart.defaults.color = '#94a3b8';
Chart.defaults.font.family = "'Plus Jakarta Sans', 'Inter', sans-serif";
Chart.defaults.scale.grid.color = 'rgba(255, 255, 255, 0.05)';

const instances = {};

const brl = (v) => `R$ ${Number(v).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}`;
const tickBRL = (v) => `R$ ${Number(v).toLocaleString('pt-BR', { notation: 'compact', maximumFractionDigits: 1 })}`;

/**
 * Cria o gráfico na primeira vez; nas próximas apenas troca labels/dados e chama update()
 * (evita destruir/recriar 5 gráficos a cada alteração de estado).
 */
function upsertChart(key, canvas, makeConfig, labels, datasets) {
    if (!canvas) return;
    const inst = instances[key];
    if (inst && inst.canvas === canvas) {
        inst.data.labels = labels;
        inst.data.datasets = datasets;
        inst.update();
        return inst;
    }
    if (inst) inst.destroy();
    const cfg = makeConfig();
    cfg.data = { labels, datasets };
    instances[key] = new Chart(canvas, cfg);
    return instances[key];
}

const tooltipPadrao = {
    mode: 'index',
    intersect: false,
    callbacks: { label: (ctx) => `${ctx.dataset.label}: ${brl(ctx.parsed.y)}` }
};

export const chartRenderer = {
    /**
     * Gráfico 1: Balanço Mensal (Entradas Realizadas vs Gastos Totais)
     */
    renderBalanco(despesas, cartoes, receitas, mesAtual) {
        const ctx = document.getElementById('chartBalanco');
        if (!ctx) return;

        const mesesLista = calcEngine.getMesesLista(mesAtual);
        const labels = mesesLista.map(m => calcEngine.formatMesNome(m));

        const dataGanhos = mesesLista.map(mes => {
            const resRec = calcEngine.filtrarReceitas(receitas || [], mes, 'ALL');
            return parseFloat(resRec.totalReceitas.toFixed(2));
        });

        const dataGastos = mesesLista.map(mes => {
            const result = calcEngine.filtrarDespesas(despesas, mes, 'ALL', 'ALL');
            return parseFloat(result.totalGeral.toFixed(2));
        });

        upsertChart('balanco', ctx, () => ({
            type: 'bar',
            options: {
                responsive: true,
                maintainAspectRatio: false,
                plugins: {
                    legend: { display: true, position: 'top', align: 'end' },
                    tooltip: tooltipPadrao
                },
                scales: { y: { beginAtZero: true, ticks: { callback: tickBRL } } }
            }
        }), labels, [
            { label: 'Entradas & Salários (R$)', data: dataGanhos, backgroundColor: '#10b981', borderRadius: 6, barPercentage: 0.7 },
            { label: 'Saídas Gerais & Faturas (R$)', data: dataGastos, backgroundColor: '#f43f5e', borderRadius: 6, barPercentage: 0.7 }
        ]);
    },

    /**
     * Gráfico 2: Gastos por Categoria (Rosca / Doughnut)
     */
    renderCategorias(despesas, mesAtual) {
        const ctx = document.getElementById('chartCategorias');
        if (!ctx) return;

        const catData = calcEngine.calcGastosPorCategoria(despesas, mesAtual);
        const temDados = catData.labels.length > 0;

        const colors = [
            '#06b6d4', '#8b5cf6', '#f43f5e', '#f59e0b', '#10b981', '#3b82f6', '#ec4899', '#64748b'
        ];

        // O tooltip lê `catData` mais recente via objeto mutável
        const ref = instances.__catRef || (instances.__catRef = {});
        ref.catData = catData;

        upsertChart('categorias', ctx, () => ({
            type: 'doughnut',
            options: {
                responsive: true,
                maintainAspectRatio: false,
                cutout: '72%',
                plugins: {
                    legend: { display: true, position: 'bottom', labels: { boxWidth: 12, padding: 10, font: { size: 11 } } },
                    tooltip: {
                        callbacks: {
                            label: (c) => {
                                const cd = ref.catData;
                                if (!cd || cd.labels.length === 0) return 'Sem dados';
                                const pct = ((c.parsed / cd.total) * 100).toFixed(1);
                                return `${c.label}: ${brl(c.parsed)} (${pct}%)`;
                            }
                        }
                    }
                }
            }
        }), temDados ? catData.labels : ['Sem Gastos'], [{
            data: temDados ? catData.data : [1],
            backgroundColor: temDados
                ? catData.labels.map((_, i) => colors[i % colors.length])
                : ['rgba(255,255,255,0.1)'],
            borderWidth: 2,
            borderColor: '#0f172a'
        }]);
    },

    /**
     * Gráfico 3: Projeção de Faturas de Cartão e Contas (Próximos 12 Meses)
     */
    renderFaturas(despesas, cartoes, mesAtual) {
        const ctx = document.getElementById('chartFaturas');
        if (!ctx) return;

        const proj = calcEngine.calcProjecaoFaturas(despesas, cartoes, mesAtual);

        upsertChart('faturas', ctx, () => ({
            type: 'bar',
            options: {
                responsive: true,
                maintainAspectRatio: false,
                scales: {
                    x: { stacked: true },
                    y: { stacked: true, beginAtZero: true, ticks: { callback: tickBRL } }
                },
                plugins: {
                    legend: { display: true, position: 'top', align: 'end' },
                    tooltip: tooltipPadrao
                }
            }
        }), proj.labels, proj.datasets.length > 0 ? proj.datasets : [{
            label: 'Sem compras parceladas ou faturas',
            data: proj.labels.map(() => 0),
            backgroundColor: '#64748b'
        }]);
    },

    /**
     * Gráfico 4: Evolução do Patrimônio e Simulador (Área de Crescimento em 5 Anos)
     */
    renderInvestimentos(investimentos, config) {
        const ctxDashboard = document.getElementById('chartInvestimentos');
        const ctxSimulador = document.getElementById('chartSimulador');

        const invCalc = calcEngine.calcInvestimentos(investimentos, config);
        const chartData = invCalc.chartData;

        // Uma função de configuração por gráfico (assim as funções de formatação não se perdem)
        const makeConfig = () => ({
            type: 'line',
            options: {
                responsive: true,
                maintainAspectRatio: false,
                plugins: {
                    legend: { display: false },
                    tooltip: { callbacks: { label: (c) => `Patrimônio: ${brl(c.parsed.y)}` } }
                },
                scales: { y: { beginAtZero: false, ticks: { callback: tickBRL } } }
            }
        });
        const datasets = [{
            label: 'Patrimônio Projetado (R$)',
            data: chartData.data,
            borderColor: '#8b5cf6',
            backgroundColor: 'rgba(139, 92, 246, 0.15)',
            borderWidth: 3,
            fill: true,
            tension: 0.4,
            pointBackgroundColor: '#8b5cf6',
            pointBorderColor: '#fff',
            pointRadius: 5
        }];

        upsertChart('investimentos', ctxDashboard, makeConfig, chartData.labels, datasets);
        upsertChart('simulador', ctxSimulador, makeConfig, chartData.labels, datasets.map(d => ({ ...d })));
    },

    /**
     * Gráfico 5 (NOVO V3): Previsibilidade Mês a Mês (Sem Simulação vs Com Simulação)
     */
    renderPrevisibilidade(projChartData) {
        const ctx = document.getElementById('chartPrevisibilidade');
        if (!ctx || !projChartData) return;

        upsertChart('previsibilidade', ctx, () => ({
            type: 'bar',
            options: {
                responsive: true,
                maintainAspectRatio: false,
                plugins: {
                    legend: { display: true, position: 'top', align: 'end' },
                    tooltip: tooltipPadrao
                },
                scales: { y: { beginAtZero: true, ticks: { callback: tickBRL } } }
            }
        }), projChartData.labels, [
            { label: 'Sobra Líquida Esperada (Sem o Novo Compromisso)', data: projChartData.baseData, backgroundColor: '#10b981', borderRadius: 6, barPercentage: 0.65 },
            { label: 'Sobra Líquida COM a Simulação', data: projChartData.simData, backgroundColor: '#8b5cf6', borderRadius: 6, barPercentage: 0.65 }
        ]);
    },

    updateAllCharts(stateData) {
        this.renderBalanco(stateData.despesas, stateData.cartoes, stateData.receitas, stateData.config.mesAtual);
        this.renderCategorias(stateData.despesas, stateData.config.mesAtual);
        this.renderFaturas(stateData.despesas, stateData.cartoes, stateData.config.mesAtual);
        this.renderInvestimentos(stateData.investimentos, stateData.config);
    }
};
