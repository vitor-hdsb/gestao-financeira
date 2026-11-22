export default async function handler(req, res) {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

    if (req.method === 'OPTIONS') {
        return res.status(200).end();
    }

    if (req.method !== 'POST') {
        return res.status(405).json({ ok: false, erro: 'Use POST.' });
    }

    try {
        const body = typeof req.body === 'string' ? JSON.parse(req.body) : (req.body || {});
        const apiKey = String(body.apiKey || process.env.GEMINI_API_KEY || '').trim();
        const question = String(body.question || 'Faça um diagnóstico executivo completo das minhas finanças neste mês.').trim();
        const context = body.context || {};

        if (!apiKey) {
            return res.status(200).json({
                ok: false,
                useLocalFallback: true,
                erro: 'Chave Gemini não configurada.'
            });
        }

        const systemPrompt = [
            'Você é o Nexus AI Advisor, um consultor financeiro pessoal brasileiro de elite (nível CFP®).',
            'Analise os dados reais do usuário abaixo e responda de forma direta, prática, acolhedora e objetiva em Português do Brasil.',
            'Regras importantes:',
            '1. Considere sempre que "gastoProprioMeu" é a parte que realmente sai do bolso do usuário (já descontando o rateio de terceiros como Rafael, Embraer, Bruno).',
            '2. Cite números exatos em R$ e nomes reais das despesas/categorias do contexto.',
            '3. Use formatação limpa com tópicos curtos e negrito (**texto**) nos valores principais.',
            '4. Nunca invente transações que não estejam no JSON de contexto.'
        ].join('\n');

        const userPrompt = `CONTEXTO FINANCEIRO ATUAL DO USUÁRIO (JSON):\n${JSON.stringify(context, null, 2)}\n\nPERGUNTA / SOLICITAÇÃO DO USUÁRIO:\n${question}`;

        const models = ['gemini-2.5-flash', 'gemini-2.0-flash', 'gemini-1.5-flash'];
        let lastErr = 'Falha ao consultar Gemini.';

        for (const model of models) {
            const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`;
            const gRes = await fetch(url, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    system_instruction: { parts: [{ text: systemPrompt }] },
                    contents: [{ role: 'user', parts: [{ text: userPrompt }] }],
                    generationConfig: {
                        temperature: 0.35,
                        maxOutputTokens: 900
                    }
                })
            });

            if (gRes.ok) {
                const gData = await gRes.json();
                const reply = gData?.candidates?.[0]?.content?.parts?.map(p => p.text).filter(Boolean).join('\n') || '';
                if (reply) {
                    return res.status(200).json({ ok: true, model, resposta: reply });
                }
            } else {
                const errJson = await gRes.json().catch(() => ({}));
                lastErr = errJson?.error?.message || `HTTP ${gRes.status}`;
                if (gRes.status === 400 && /API_KEY_INVALID|key not valid/i.test(lastErr)) {
                    break;
                }
            }
        }

        return res.status(200).json({
            ok: false,
            useLocalFallback: true,
            erro: lastErr
        });
    } catch (err) {
        return res.status(200).json({
            ok: false,
            useLocalFallback: true,
            erro: err.message || String(err)
        });
    }
}
