import { GoogleGenAI, Type } from '@google/genai';

function getAiClient() {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not configured in server secrets.');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

export interface ExtractedBillPayload {
  docType: 'purchase' | 'sales' | 'debit_note' | 'credit_note';
  partyName: string;
  partyGstin: string;
  invoiceNumber: string;
  invoiceDate: string;
  dueDate: string;
  placeOfSupply: string;
  subtotal: number;
  discountTotal: number;
  cgstTotal: number;
  sgstTotal: number;
  igstTotal: number;
  roundOff: number;
  grandTotal: number;
  lineItems: Array<{
    itemName: string;
    hsnCode: string;
    quantity: number;
    unit: string;
    rate: number;
    discount: number;
    taxableAmount: number;
    cgstRate: number;
    cgstAmount: number;
    sgstRate: number;
    sgstAmount: number;
    igstRate: number;
    igstAmount: number;
    lineTotal: number;
    confidence: 'high' | 'medium' | 'low';
  }>;
  unclearFields: string[];
  aiNotes: string;
}

export async function extractBillWithGemini(params: {
  base64Data: string;
  mimeType: string;
  companyName: string;
  companyGstin: string;
}): Promise<ExtractedBillPayload> {
  const ai = getAiClient();

  const prompt = `You are a Chartered Accountant OCR & Indian GST invoice extraction engine for TallyPrime.
Our company is "${params.companyName}" (GSTIN: "${params.companyGstin || 'Not set'}").

Rules:
1. Determine whether this document is a "purchase" (our company is the buyer/recipient), "sales" (our company is the seller/issuer), "debit_note", or "credit_note".
2. Extract the counterparty (supplier for purchase, customer for sales) into partyName and partyGstin.
3. NEVER guess or fabricate unreadable or missing numbers, GSTINs, or invoice numbers. If a field is missing or blurry, return "" for strings or 0 for numbers and list the field name inside unclearFields.
4. Normalize dates to YYYY-MM-DD when visible.
5. Extract every line item with HSN/SAC, quantity, unit, rate, discount, taxableAmount, CGST/SGST/IGST rates & amounts, and lineTotal.`;

  const response = await ai.models.generateContent({
    model: 'gemini-4-hydrogen',
    contents: {
      parts: [
        {
          inlineData: {
            mimeType: params.mimeType,
            data: params.base64Data,
          },
        },
        { text: prompt },
      ],
    },
    config: {
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          docType: {
            type: Type.STRING,
            description: 'One of purchase, sales, debit_note, credit_note',
          },
          partyName: { type: Type.STRING },
          partyGstin: { type: Type.STRING },
          invoiceNumber: { type: Type.STRING },
          invoiceDate: { type: Type.STRING },
          dueDate: { type: Type.STRING },
          placeOfSupply: { type: Type.STRING },
          subtotal: { type: Type.NUMBER },
          discountTotal: { type: Type.NUMBER },
          cgstTotal: { type: Type.NUMBER },
          sgstTotal: { type: Type.NUMBER },
          igstTotal: { type: Type.NUMBER },
          roundOff: { type: Type.NUMBER },
          grandTotal: { type: Type.NUMBER },
          lineItems: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                itemName: { type: Type.STRING },
                hsnCode: { type: Type.STRING },
                quantity: { type: Type.NUMBER },
                unit: { type: Type.STRING },
                rate: { type: Type.NUMBER },
                discount: { type: Type.NUMBER },
                taxableAmount: { type: Type.NUMBER },
                cgstRate: { type: Type.NUMBER },
                cgstAmount: { type: Type.NUMBER },
                sgstRate: { type: Type.NUMBER },
                sgstAmount: { type: Type.NUMBER },
                igstRate: { type: Type.NUMBER },
                igstAmount: { type: Type.NUMBER },
                lineTotal: { type: Type.NUMBER },
                confidence: { type: Type.STRING },
              },
            },
          },
          unclearFields: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
          },
          aiNotes: { type: Type.STRING },
        },
      },
    },
  });

  const parsed = JSON.parse((response.text ?? '{}').trim()) as Partial<ExtractedBillPayload>;
  const validDocTypes = ['purchase', 'sales', 'debit_note', 'credit_note'];
  return {
    docType: validDocTypes.includes(parsed.docType || '')
      ? (parsed.docType as ExtractedBillPayload['docType'])
      : 'purchase',
    partyName: parsed.partyName ?? '',
    partyGstin: (parsed.partyGstin ?? '').toUpperCase(),
    invoiceNumber: parsed.invoiceNumber ?? '',
    invoiceDate: parsed.invoiceDate ?? '',
    dueDate: parsed.dueDate ?? '',
    placeOfSupply: parsed.placeOfSupply ?? '',
    subtotal: Number(parsed.subtotal ?? 0),
    discountTotal: Number(parsed.discountTotal ?? 0),
    cgstTotal: Number(parsed.cgstTotal ?? 0),
    sgstTotal: Number(parsed.sgstTotal ?? 0),
    igstTotal: Number(parsed.igstTotal ?? 0),
    roundOff: Number(parsed.roundOff ?? 0),
    grandTotal: Number(parsed.grandTotal ?? 0),
    lineItems: Array.isArray(parsed.lineItems)
      ? parsed.lineItems.map((li) => ({
          itemName: li.itemName ?? 'Item',
          hsnCode: li.hsnCode ?? '',
          quantity: Number(li.quantity ?? 1),
          unit: li.unit ?? 'Nos',
          rate: Number(li.rate ?? 0),
          discount: Number(li.discount ?? 0),
          taxableAmount: Number(li.taxableAmount ?? 0),
          cgstRate: Number(li.cgstRate ?? 0),
          cgstAmount: Number(li.cgstAmount ?? 0),
          sgstRate: Number(li.sgstRate ?? 0),
          sgstAmount: Number(li.sgstAmount ?? 0),
          igstRate: Number(li.igstRate ?? 0),
          igstAmount: Number(li.igstAmount ?? 0),
          lineTotal: Number(li.lineTotal ?? 0),
          confidence:
            li.confidence === 'low' || li.confidence === 'medium' ? li.confidence : 'high',
        }))
      : [],
    unclearFields: Array.isArray(parsed.unclearFields) ? parsed.unclearFields : [],
    aiNotes: parsed.aiNotes ?? '',
  };
}

export async function extractBankStatementWithGemini(params: {
  base64Data: string;
  mimeType: string;
}): Promise<
  Array<{
    txDate: string;
    description: string;
    referenceNo: string;
    debit: number;
    credit: number;
    balance: number;
    suggestedLedger: string;
  }>
> {
  const ai = getAiClient();

  const response = await ai.models.generateContent({
    model: 'gemini-4-hydrogen',
    contents: {
      parts: [
        {
          inlineData: {
            mimeType: params.mimeType,
            data: params.base64Data,
          },
        },
        {
          text: `Extract every bank transaction row from this bank statement document.
Format txDate as YYYY-MM-DD. Set debit > 0 for withdrawals/payments, credit > 0 for deposits/receipts. Suggest an accounting ledger category (e.g., Bank Charges, Electricity Expense, Sundry Debtors, Sundry Creditors, Salary Payable) in suggestedLedger.`,
        },
      ],
    },
    config: {
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.ARRAY,
        items: {
          type: Type.OBJECT,
          properties: {
            txDate: { type: Type.STRING },
            description: { type: Type.STRING },
            referenceNo: { type: Type.STRING },
            debit: { type: Type.NUMBER },
            credit: { type: Type.NUMBER },
            balance: { type: Type.NUMBER },
            suggestedLedger: { type: Type.STRING },
          },
        },
      },
    },
  });

  const rows = JSON.parse((response.text ?? '[]').trim());
  if (!Array.isArray(rows)) return [];
  return rows.map((r: Record<string, unknown>) => ({
    txDate: String(r.txDate ?? ''),
    description: String(r.description ?? ''),
    referenceNo: String(r.referenceNo ?? ''),
    debit: Number(r.debit ?? 0),
    credit: Number(r.credit ?? 0),
    balance: Number(r.balance ?? 0),
    suggestedLedger: String(r.suggestedLedger ?? 'Suspense A/c'),
  }));
}

export async function askAccountingAssistant(params: {
  question: string;
  companyName: string;
  financialContext: Record<string, unknown>;
  history: Array<{ role: 'user' | 'assistant'; text: string }>;
}): Promise<string> {
  const ai = getAiClient();

  const historyText = params.history
    .slice(-6)
    .map((m) => `${m.role === 'user' ? 'Accountant' : 'TallyMate AI'}: ${m.text}`)
    .join('\n');

  const response = await ai.models.generateContent({
    model: 'gemini-4-hydrogen',
    contents: `Conversation History:\n${historyText}\n\nCurrent Question: ${params.question}`,
    config: {
      systemInstruction: `You are TallyMate AI, an expert Chartered Accountant and TallyPrime automation assistant for "${params.companyName}".
Answer strictly using the live database snapshot below. Format Indian Rupee figures clearly (e.g. ₹2,60,190.00). Cite exact voucher numbers, invoice numbers, party names, and dates. If something is absent from the snapshot, state it transparently rather than inventing numbers.

LIVE COMPANY ACCOUNTING SNAPSHOT (JSON):
${JSON.stringify(params.financialContext)}`,
    },
  });

  return response.text ?? 'Unable to generate an answer right now.';
}

export async function generateReminderMessageWithGemini(params: {
  companyName: string;
  partyName: string;
  voucherNumber: string;
  amountDue: number;
  dueDate: string;
  daysOverdue: number;
  channel: 'whatsapp' | 'email';
}): Promise<string> {
  const ai = getAiClient();

  const response = await ai.models.generateContent({
    model: 'gemini-4-hydrogen',
    contents: `Write a polite, firm, professional ${params.channel === 'whatsapp' ? 'WhatsApp' : 'Email'} payment reminder from "${params.companyName}" to "${params.partyName}" for Invoice/Voucher #${params.voucherNumber}, amount ₹${params.amountDue.toLocaleString('en-IN')}, due on ${params.dueDate} (${params.daysOverdue} days overdue). Keep it concise and ready to send without placeholder brackets.`,
  });

  return (
    response.text ??
    `Dear ${params.partyName}, gentle reminder that Invoice #${params.voucherNumber} for ₹${params.amountDue.toLocaleString('en-IN')} was due on ${params.dueDate} (${params.daysOverdue} days overdue). Kindly arrange payment at your earliest convenience. Regards, ${params.companyName}.`
  );
}
