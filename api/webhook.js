import { parseBankNotification } from '../js/notificationParser.js';

const FIREBASE_PROJECT_ID = 'gestaofinanceira-e99b3';

function toFirestoreFields(obj) {
    const fields = {};
    for (const [k, v] of Object.entries(obj)) {
        if (v === undefined || v === null) {
            fields[k] = { stringValue: '' };
        } else if (typeof v === 'boolean') {
            fields[k] = { booleanValue: v };
        } else if (typeof v === 'number') {
            if (Number.isInteger(v) && k === 'parcelas') {
                fields[k] = { integerValue: String(v) };
            } else {
                fields[k] = { doubleValue: v };
            }
        } else {
            fields[k] = { stringValue: String(v) };
        }
    }
    return { fields };
}

export default async function handler(req, res) {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Webhook-Token');

    if (req.method === 'OPTIONS') {
        return res.status(200).end();
    }

    try {
        let body = req.body || {};
        if (typeof body === 'string') {
            const trimmed = body.trim();
            // Sanitiza quebras de linha literais que o MacroDroid/Tasker no Android pode injetar dentro de strings JSON
            const sanitizedJson = trimmed.replace(/\r?\n/g, ' ');
            try {
                body = JSON.parse(sanitizedJson);
            } catch (_) {
                if (trimmed.includes('=') && !trimmed.startsWith('{')) {
                    body = Object.fromEntries(new URLSearchParams(trimmed));
                } else {
                    body = { text: trimmed };
                }
            }
        }

        const query = req.query || {};
        const payload = { ...query, ...body };

        const uid = String(payload.uid || req.headers['x-user-id'] || '').trim();
        const authHeader = String(req.headers['authorization'] || '').replace(/^Bearer\s+/i, '').trim();
        const token = String(payload.token || req.headers['x-webhook-token'] || authHeader || '').trim();

        if (!uid || !token || token.length < 16) {
            return res.status(401).json({
                ok: false,
                erro: 'UID ou Token do Webhook ausente/inválido. Copie a URL completa na aba iPhone Sync do Nexus Finance.'
            });
        }

        const parsed = parseBankNotification(payload);
        const isRejected = parsed.ignorado || !parsed.valorTotal || parsed.valorTotal <= 0;
        const motivoIgnorado = parsed.ignorado
            ? 'Notificação filtrada (não é compra efetivada)'
            : (!parsed.valorTotal || parsed.valorTotal <= 0 ? 'Sem valor monetário explícito (R$, US$, $, €)' : '');

        const firestoreDoc = toFirestoreFields({
            token,
            ignorado: isRejected,
            motivoIgnorado,
            entryType: parsed.entryType,
            paymentChannel: parsed.paymentChannel,
            descricao: parsed.descricao,
            valorTotal: parsed.valorTotal || 0,
            valorParcela: parsed.valorParcela || 0,
            parcelas: parsed.parcelas || 1,
            tipo: parsed.tipo,
            categoria: parsed.categoria,
            natureza: parsed.natureza,
            data: parsed.data,
            bankHint: parsed.bankHint || '',
            cardLast4: parsed.cardLast4 || '',
            cardLabel: parsed.cardLabel || '',
            rawText: parsed.rawText || '',
            source: 'iphone',
            createdAt: new Date().toISOString()
        });

        const url = `https://firestore.googleapis.com/v1/projects/${FIREBASE_PROJECT_ID}/databases/(default)/documents/users/${encodeURIComponent(uid)}/webhook_inbox`;
        const fsRes = await fetch(url, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(firestoreDoc)
        });

        if (!fsRes.ok) {
            const errData = await fsRes.json().catch(() => ({}));
            const status = fsRes.status;
            return res.status(status === 403 ? 403 : 500).json({
                ok: false,
                erro: status === 403
                    ? 'Token do Webhook inválido ou não sincronizado com a nuvem. Abra o Nexus Finance para sincronizar seu token.'
                    : (errData.error?.message || 'Erro ao gravar no Firestore.')
            });
        }

        // Grava log bruto completo em users/{uid}/webhook_logs (retido por 10 dias / últimas 30 notificações)
        const nowMs = Date.now();
        const sanitizedPayload = { ...payload };
        if (sanitizedPayload.token) sanitizedPayload.token = '***';
        const logDoc = toFirestoreFields({
            token,
            method: req.method || 'POST',
            rawPayloadJson: JSON.stringify(sanitizedPayload).slice(0, 8000),
            parsedJson: JSON.stringify(parsed).slice(0, 4000),
            ignorado: isRejected,
            motivoIgnorado,
            createdAt: new Date(nowMs).toISOString(),
            createdAtMs: nowMs,
            expiresAtMs: nowMs + 10 * 24 * 60 * 60 * 1000
        });
        const logsUrl = `https://firestore.googleapis.com/v1/projects/${FIREBASE_PROJECT_ID}/databases/(default)/documents/users/${encodeURIComponent(uid)}/webhook_logs`;
        await fetch(logsUrl, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(logDoc)
        }).catch(() => {});

        if (isRejected) {
            return res.status(200).json({
                ok: true,
                ignorado: true,
                mensagem: `ℹ️ Notificação recusada automaticamente: ${motivoIgnorado}`
            });
        }

        const valorFmt = parsed.valorTotal.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
        const parcTxt = parsed.parcelas > 1 ? ` (${parsed.parcelas}x)` : '';

        return res.status(200).json({
            ok: true,
            mensagem: `✅ ${valorFmt}${parcTxt} em ${parsed.descricao} (${parsed.categoria}) enviado para o Nexus Finance!`,
            transacao: parsed
        });
    } catch (err) {
        return res.status(500).json({
            ok: false,
            erro: 'Falha interna no processamento do Webhook: ' + (err.message || String(err))
        });
    }
}
