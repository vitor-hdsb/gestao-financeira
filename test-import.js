import assert from 'node:assert/strict';
import {
    localISODate,
    localMonth,
    offsetMonth,
    shiftDateMonths,
    escapeHtml,
    stripUndefined
} from './js/utils.js';
import {
    calcEngine,
    isReceitaBeneficio
} from './js/calculations.js';
import { importCsv, parseInstallment } from './js/importCsv.js';
import { parseBankNotification } from './js/notificationParser.js';
import { aiAdvisor } from './js/aiAdvisor.js';

global.File = class File {
    constructor(chunks, name) {
        this.name = name;
        this.content = chunks[0];
    }
};

global.FileReader = class FileReader {
    readAsText(file) {
        setTimeout(() => {
            if (this.onload) {
                this.onload({ target: { result: file.content } });
            }
        }, 5);
    }
};

async function runTests() {
    console.log('=== Iniciando Suite de Testes Automatizados ===');

    // 1. Testes de utils.js
    const dLocal = new Date(2026, 2, 5, 22, 30, 0); // 2026-03-05 22:30 local
    assert.equal(localISODate(dLocal), '2026-03-05', 'localISODate deve respeitar fuso local');
    assert.equal(localMonth(dLocal), '2026-03', 'localMonth deve respeitar fuso local');
    assert.equal(offsetMonth('2026-01', -1), '2025-12', 'offsetMonth deve voltar ano corretamente');
    assert.equal(offsetMonth('2026-11', 2), '2027-01', 'offsetMonth deve avançar ano corretamente');
    assert.equal(shiftDateMonths('2026-03-31', -1), '2026-02-28', 'shiftDateMonths deve limitar último dia do mês');
    assert.equal(escapeHtml('<img src=x onerror=alert(1)>'), '&lt;img src=x onerror=alert(1)&gt;', 'escapeHtml deve sanitizar XSS');
    assert.deepEqual(
        stripUndefined({ a: 1, b: undefined, nested: { c: 'ok', d: undefined } }),
        { a: 1, nested: { c: 'ok' } },
        'stripUndefined deve remover campos undefined recursivamente'
    );
    console.log('✓ utils.js passou em todos os testes');

    // 2. Memoização O(N) para fixo_variavel em calculations.js
    const despFixoVar = {
        id: 'fv1',
        desc: 'Conta de Luz',
        valorTotal: 200,
        valorParcela: 200,
        parcelas: 1,
        tipo: 'A vista',
        data: '2024-01-10',
        natureza: 'fixo_variavel',
        valoresMensais: { '2024-01': 200, '2024-02': 230, '2024-03': 260 }
    };
    const t0 = performance.now();
    const memo = new Map();
    const inc24 = calcEngine.getIncidenciaDespesaNoMes(despFixoVar, '2026-12', memo);
    const elapsedMs = performance.now() - t0;
    assert.equal(inc24?.ativa, true);
    assert.ok(elapsedMs < 50, `Cálculo de 36 meses fixo_variavel deve ser instantâneo (<50ms), levou ${elapsedMs.toFixed(2)}ms`);

    // 3. Encerramento de recorrência (dataFim)
    const despEncerrada = {
        ...despFixoVar,
        id: 'fv2',
        data: '2026-01-10',
        dataFim: '2026-05'
    };
    assert.equal(calcEngine.getIncidenciaDespesaNoMes(despEncerrada, '2026-05')?.ativa, true, 'Deve incidir até o mês de dataFim');
    assert.equal(calcEngine.getIncidenciaDespesaNoMes(despEncerrada, '2026-06'), null, 'Não deve incidir após dataFim');

    // 4. calcFixoVsVariavel deve popular itensFixos
    const fvRes = calcEngine.calcFixoVsVariavel([despFixoVar], '2026-03');
    assert.equal(fvRes.itensFixos.length, 1, 'itensFixos deve incluir fixo_variavel/fixo_absoluto');

    // 5. calcGastosPorCategoria deve respeitar rateio (valorMeu)
    const despRateada = {
        id: 'r1',
        desc: 'Jantar Dividido',
        valorTotal: 300,
        valorParcela: 300,
        parcelas: 1,
        tipo: 'A vista',
        data: '2026-03-15',
        cat: 'Alimentação',
        natureza: 'variavel',
        rateio: { meu: 40, Amigo: 60 }
    };
    const catRes = calcEngine.calcGastosPorCategoria([despRateada], '2026-03');
    assert.equal(catRes.data[0], 120, 'Gastos por categoria deve considerar apenas a parte meu (40% de 300 = 120)');

    // 6. calcContasSaldos deve ignorar órfãos e expor somaSaldosContas e saldoTotalAcumulado
    const contas = [{ id: 'c1', nome: 'Conta Principal', saldoInicial: 1000 }];
    const cartoes = [{ id: 'card1', nome: 'Cartão Nubank' }];
    const receitas = [{ id: 'rec1', desc: 'Salário', valor: 5000, data: '2026-03-05', contaId: 'c1', fixo: false }];
    const despesasContas = [
        { id: 'd_ok', desc: 'Compra Débito', valorTotal: 500, valorParcela: 500, parcelas: 1, tipo: 'A vista', data: '2026-03-10', cartaoId: 'c1', natureza: 'variavel' },
        { id: 'd_orfao', desc: 'Cartão Excluído', valorTotal: 900, valorParcela: 900, parcelas: 1, tipo: 'A vista', data: '2026-03-10', cartaoId: 'deleted_card_id', natureza: 'variavel' }
    ];
    const saldosRes = calcEngine.calcContasSaldos(contas, receitas, despesasContas, '2026-03', cartoes);
    assert.equal(saldosRes.somaSaldosContas, 5500, 'somaSaldosContas deve ser 1000 + 5000 - 500 = 5500 (ignorando órfão)');
    assert.equal(saldosRes.saldoTotalAcumulado, 5500, 'saldoTotalAcumulado sem faturas de cartão ativo deve ser 5500');

    // 7. calcInvestimentos deve aceitar taxa 0%
    const invZero = calcEngine.calcInvestimentos([{ id: 'i1', nome: 'Caixa', valor: 1000, taxa: 0 }], { simTaxa: 0.85, simAporte: 0 });
    assert.equal(invZero.rendimentoMensalTotal, 0, 'Rendimento com taxa 0% deve ser 0');

    // 8. isReceitaBeneficio não deve ter falsos positivos
    assert.equal(isReceitaBeneficio({ desc: 'Carga VA Mensal', cat: 'Benefício' }), true);
    assert.equal(isReceitaBeneficio({ desc: 'Vale Refeição (VR)', cat: 'Outros' }), true);
    assert.equal(isReceitaBeneficio({ desc: 'Venda de Carro', cat: 'Outros' }), false);
    assert.equal(isReceitaBeneficio({ desc: 'Freelance Java', cat: 'Serviços/Freelance' }), false);
    assert.equal(isReceitaBeneficio({ desc: 'Aluguel Vaga Garagem', cat: 'Aluguel Recebido' }), false);
    console.log('✓ calculations.js passou em todos os testes');

    // 9. parseInstallment e importCsv
    assert.deepEqual(parseInstallment('03/10', 'Compra Loja'), { atual: 3, total: 10 });
    assert.deepEqual(parseInstallment('', 'Notebook Parcela 2 de 5'), { atual: 2, total: 5 });
    assert.deepEqual(parseInstallment('Única', 'Supermercado'), { atual: 1, total: 1 });

    const csvContent = `Data;Lançamento;Parcela;Valor\n15/06/2026;Compra Amazon;03/10;150,00`;
    const fakeFile = new File([csvContent], 'extrato.csv');
    const parsedCsv = await importCsv(fakeFile);
    assert.equal(parsedCsv.length, 1);
    assert.equal(parsedCsv[0].installment, 10);
    assert.equal(parsedCsv[0].currentInstallment, 3);
    assert.equal(parsedCsv[0].rawAmount, 150);
    console.log('✓ importCsv.js passou em todos os testes');

    // 10. parseBankNotification (iPhone Apple Pay & Notificações de Bancos)
    const n1 = parseBankNotification('Compra de R$ 48,90 APROVADA em IFOOD *IFOOD BR para o cartão C6 final 1234');
    assert.equal(n1.entryType, 'despesa');
    assert.equal(n1.paymentChannel, 'cartao');
    assert.equal(n1.valorTotal, 48.9);
    assert.equal(n1.descricao, 'IFOOD *IFOOD BR');
    assert.equal(n1.categoria, 'Alimentação');
    assert.equal(n1.bankHint, 'C6');
    assert.equal(n1.cardLast4, '1234');

    const n2 = parseBankNotification('Compra aprovada no seu cartão Nubank de R$ 300,00 em AMAZON BR em 3x');
    assert.equal(n2.parcelas, 3);
    assert.equal(n2.valorTotal, 300);
    assert.equal(n2.valorParcela, 100);
    assert.equal(n2.bankHint, 'Nubank');

    // Pix / transferências explícitas (não são compra no cartão) devem ser recusadas automaticamente
    const n3 = parseBankNotification('Transferência Pix enviada de R$ 85,50 para Posto Shell');
    assert.equal(n3.ignorado, true, 'Transferência Pix enviada deve ser ignorada');

    const n4 = parseBankNotification('Você recebeu um Pix de R$ 1.500,00 de Cliente Freelance');
    assert.equal(n4.ignorado, true, 'Pix recebido deve ser ignorado');

    const nPixFeito = parseBankNotification('Feito. Pix enviado R$108,04');
    assert.equal(nPixFeito.ignorado, true, 'Feito. Pix enviado deve ser ignorado');

    const n5 = parseBankNotification({ merchant: 'DROGASIL', amount: 'R$ 64,20', card: 'Nubank' });
    assert.equal(n5.valorTotal, 64.2);
    assert.equal(n5.descricao, 'DROGASIL');
    assert.equal(n5.categoria, 'Saúde');
    assert.equal(n5.bankHint, 'Nubank');

    // Teste com variáveis nativas do gatilho "Quando eu receber uma notificação do app" no iOS
    const n6 = parseBankNotification({
        titulo: 'Compra no crédito aprovada',
        subtitulo: 'Cartão Virtual',
        corpo: 'Compra de R$ 450,00 em 3x aprovada em MERCADO LIVRE para o cartão virtual com final 9876.',
        app: 'C6 Bank',
        data: '21/11/2026 12:48'
    });
    assert.equal(n6.entryType, 'despesa');
    assert.equal(n6.paymentChannel, 'cartao');
    assert.equal(n6.valorTotal, 450);
    assert.equal(n6.valorParcela, 150);
    assert.equal(n6.parcelas, 3);
    assert.equal(n6.bankHint, 'C6');
    assert.equal(n6.cardLast4, '9876');
    assert.equal(n6.descricao, 'MERCADO LIVRE');
    assert.equal(n6.ignorado, false);

    const n7 = parseBankNotification({
        titulo: 'Transferência enviada',
        subtitulo: 'Pix',
        corpo: 'Você enviou uma transferência Pix de R$ 75,00 para Padaria Central.',
        app: 'Nubank',
        destinatarios: 'Padaria Central'
    });
    assert.equal(n7.ignorado, true, 'Transferência Pix enviada deve ser ignorada');

    const n8 = parseBankNotification({
        titulo: 'Oferta especial',
        corpo: 'Você tem um empréstimo pré-aprovado de R$ 15.000,00 disponível.',
        app: 'Nubank'
    });
    assert.equal(n8.ignorado, true);

    // Teste real da notificação "Compra no cartão final 8431, de R$ 48,00, em 21/11/26, às 13:45, em FABIANA GONCALV, aprovada."
    const n9 = parseBankNotification({
        titulo: 'Compra aprovada!',
        corpo: 'Compra no cartão final 8431, de R$ 48,00, em 21/11/26, às 13:45, em FABIANA GONCALV, aprovada.'
    });
    assert.equal(n9.valorTotal, 48);
    assert.equal(n9.cardLast4, '8431');
    assert.equal(n9.descricao, 'FABIANA GONCALV');

    // Testes Android (MacroDroid / Tasker + Carteira do Google / Google Pay)
    const nAndroidWallet = parseBankNotification({
        not_app_name: 'Carteira do Google',
        not_app_package: 'com.google.android.apps.walletnfcrel',
        not_title: 'PADARIA PÃO QUENTE',
        not_text: 'R$ 36,50 com Mastercard •••• 8431'
    });
    assert.equal(nAndroidWallet.valorTotal, 36.5);
    assert.equal(nAndroidWallet.descricao, 'PADARIA PÃO QUENTE');
    assert.equal(nAndroidWallet.cardLast4, '8431');
    assert.equal(nAndroidWallet.categoria, 'Alimentação');

    const nAndroidPkg = parseBankNotification({
        pacote: 'com.nu.production',
        titulo: 'Compra aprovada no cartão',
        corpo: 'Compra de R$ 90,00 aprovada em Posto Ipiranga no cartão final 1234.'
    });
    assert.equal(nAndroidPkg.bankHint, 'Nubank');
    assert.equal(nAndroidPkg.paymentChannel, 'cartao');
    assert.equal(nAndroidPkg.valorTotal, 90);
    assert.equal(nAndroidPkg.categoria, 'Transporte');
    assert.equal(nAndroidPkg.ignorado, false);

    // Testes de filtragem anti-marketing / benefícios / validações / valores sem cifrão
    const nMkt1 = parseBankNotification({
        titulo: 'Benefícios do seu cartão Santander',
        corpo: 'Aproveite até 50% de desconto e R$ 100 de cashback na sua próxima compra!',
        app: 'Santander'
    });
    assert.equal(nMkt1.ignorado, true, 'Marketing de benefícios e cashback deve ser ignorado');

    const nMkt2 = parseBankNotification({
        titulo: 'Pontos Esfera',
        corpo: 'Você acumulou 2.500 pontos Esfera para resgatar hoje. Confira no app!',
        app: 'Santander'
    });
    assert.equal(nMkt2.ignorado, true, 'Notificação de pontos deve ser ignorada');

    const nMkt3 = parseBankNotification({
        titulo: 'Novidade para você',
        corpo: 'Seu cartão agora tem sala VIP gratuita 2 vezes ao ano.',
        app: 'C6 Bank'
    });
    assert.equal(nMkt3.ignorado, true, 'Notificação sem sinal de compra deve ser ignorada');

    const nRecused = parseBankNotification({
        titulo: 'Compra recusada',
        corpo: 'Compra recusada no cartão final 8431 de R$ 120,00 em LOJA X por saldo insuficiente.'
    });
    assert.equal(nRecused.ignorado, true, 'Compra recusada não deve ser importada');

    const nConfirmacao = parseBankNotification({
        titulo: 'É você fazendo essa compra?',
        corpo: 'É você fazendo essa compra? R$97,24 em LOJA TESTE. Responda SIM ou NÃO.'
    });
    assert.equal(nConfirmacao.ignorado, true, 'Pedido de confirmação antifraude deve ser ignorado');

    const nCartaoVerif = parseBankNotification({
        titulo: 'Cartão verificado',
        corpo: 'Seu cartão final 7048 foi verificado com sucesso.'
    });
    assert.equal(nCartaoVerif.ignorado, true, 'Cartão verificado deve ser ignorado');
    assert.equal(nCartaoVerif.valorTotal, 0, 'Número do cartão sem cifrão não deve virar valor');

    const nSteamId = parseBankNotification({
        titulo: 'STEAMGAMES',
        corpo: 'Transação 4259522 atualizada no sistema.'
    });
    assert.equal(nSteamId.valorTotal, 0, 'Número de série sem cifrão não deve virar valor');

    const nUsd = parseBankNotification('Compra aprovada em OPENAI de US$ 20.00 no cartão final 8431');
    assert.equal(nUsd.valorTotal, 20, 'Deve aceitar dólar (US$)');
    assert.equal(nUsd.ignorado, false);

    const nEur = parseBankNotification('Compra aprovada em ZARA de € 35,50 no cartão final 8431');
    assert.equal(nEur.valorTotal, 35.5, 'Deve aceitar euro (€)');
    assert.equal(nEur.ignorado, false);

    const nCarteiraSub = parseBankNotification({
        titulo: 'Itau',
        subtitulo: 'MP * Barmeritus',
        app: 'Carteira',
        corpo: 'R$ 12,00'
    });
    assert.equal(nCarteiraSub.descricao, 'MP * Barmeritus', 'Deve extrair estabelecimento do subtítulo da Carteira');
    assert.equal(nCarteiraSub.valorTotal, 12);
    assert.equal(nCarteiraSub.bankHint, 'Itaú');
    assert.equal(nCarteiraSub.ignorado, false);

    const nIofVolta = parseBankNotification({
        titulo: 'IOF de Volta',
        app: 'Nubank',
        corpo: 'Devolvemos o IOF de R$ 1,15 referente à compra na Steamgames.Com.'
    });
    assert.equal(nIofVolta.ignorado, true, 'IOF de Volta não deve ser importado como compra');
    console.log('✓ notificationParser.js (iPhone Sync + Android MacroDroid/Google Wallet) passou em todos os testes');

    // 11. Testes do Motor Nexus AI Advisor (aiAdvisor.js)
    const mockStateForAi = {
        config: {
            mesAtual: '2026-11',
            orcamentosCategorias: { 'Alimentação': 500, 'Moradia': 1000 }
        },
        contas: [{ id: 'c1', nome: 'Itaú', banco: 'Itaú', saldoInicial: 2000 }],
        cartoes: [{ id: 'card1', nome: 'Santander', limite: 5000 }],
        receitas: [{ id: 'r1', desc: 'Salário', valor: 6000, data: '2026-11-05', contaId: 'c1', fixo: true }],
        despesas: [
            {
                id: 'd1',
                desc: 'Supermercado Casa',
                valorTotal: 1000,
                valorParcela: 1000,
                parcelas: 1,
                tipo: 'A vista',
                data: '2026-11-10',
                cartaoId: 'card1',
                cat: 'Alimentação',
                natureza: 'variavel',
                rateio: { meu: 40, Rafael: 60 } // Meu = 400 (80% da meta de 500 -> status 'alerta'), Rafael = 600
            },
            {
                id: 'd2',
                desc: 'Restaurante Individual',
                valorTotal: 200,
                valorParcela: 200,
                parcelas: 1,
                tipo: 'A vista',
                data: '2026-11-12',
                cartaoId: 'card1',
                cat: 'Alimentação',
                natureza: 'variavel',
                rateio: { meu: 100 } // Soma Meu em Alimentação = 600 (> 500 -> status 'estourado')
            }
        ],
        investimentos: [],
        beneficios: { vaCarga: 800, vrCarga: 1000, diasUteis: 22, diasPassados: 10 },
        vavrGastos: []
    };

    const aiRes = aiAdvisor.analyzeFinances(mockStateForAi);
    assert.equal(aiRes.gastoMeuMes, 600, 'Gasto próprio Meu deve ser 400 + 200 = 600');
    assert.equal(aiRes.totalTerceiros, 600, 'Total terceiros (Rafael) deve ser 600');
    const alimStatus = aiRes.categoriasStatus.find(c => c.categoria === 'Alimentação');
    assert.equal(alimStatus.status, 'estourado', 'Alimentação (600 vs teto 500) deve estar com status estourado');
    assert.equal(alimStatus.excesso, 100, 'Excesso em Alimentação deve ser R$ 100');
    assert.ok(aiRes.insights.some(i => i.tipo === 'danger' && i.titulo.includes('Alimentação')), 'Deve gerar insight de estouro em Alimentação');

    const simReply = aiAdvisor.answerLocalQuestion('Posso comprar algo de R$ 1.200 em 6x?', mockStateForAi, aiRes);
    assert.ok(simReply.includes('R$ 200,00') || simReply.includes('200,00'), 'Simulador do chat deve calcular parcela de R$ 200,00');
    const rafaelReply = aiAdvisor.answerLocalQuestion('Quanto o Rafael deve no rateio?', mockStateForAi, aiRes);
    assert.ok(rafaelReply.includes('Rafael') && rafaelReply.includes('600,00'), 'Consultor deve responder o valor exato do rateio de Rafael');
    console.log('✓ aiAdvisor.js (Nexus AI Advisor) passou em todos os testes');

    console.log('=== TODOS OS TESTES PASSARAM COM SUCESSO! ===');
}

runTests().catch(err => {
    console.error('FALHA NOS TESTES:', err);
    process.exit(1);
});
