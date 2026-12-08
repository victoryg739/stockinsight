import { NextRequest, NextResponse } from 'next/server';
import { normalizeIncomeTtm, ttmInterestFromQuarters } from '@/app/utils/normalizeIncomeStatement';

const YF_BASE = 'https://valuation-yfinance.vercel.app';

export async function GET(req: NextRequest) {
    const searchParams = req.nextUrl.searchParams;
    const symbol = searchParams.get('symbol');
    const url = `${YF_BASE}/ttm_income_statement/${symbol}`;

    try {
        const response = await fetch(url, { cache: 'no-store' });
        const raw = await response.json();

        if (!raw || Object.keys(raw).length === 0) {
            return NextResponse.json({ error: 'No data found' }, { status: 404 });
        }

        const data = normalizeIncomeTtm(raw) as Record<string, Record<string, number | null>>;

        // Yahoo's TTM statement sometimes lacks Interest Expense even though the
        // quarterlies have it (e.g. NVDA): rebuild it from the last 4 quarters.
        const latestKey = Object.keys(data)[0];
        if (latestKey && data[latestKey]["Interest Expense"] == null) {
            try {
                const q = await fetch(`${YF_BASE}/quarterly_income_statement/${symbol}`, { cache: 'no-store' });
                const ttmInterest = q.ok ? ttmInterestFromQuarters(await q.json()) : null;
                if (ttmInterest != null) data[latestKey]["Interest Expense"] = ttmInterest;
            } catch {
                // leave it missing; the client defaults to 0
            }
        }

        return NextResponse.json(data);
    } catch (error) {
        return NextResponse.json({ error: 'Failed to fetch data' }, { status: 500 });
    }
}
