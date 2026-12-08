import { NextRequest, NextResponse } from 'next/server';
import { normalizeIncomeRows } from '@/app/utils/normalizeIncomeStatement';



export async function GET(req: NextRequest) {
    const searchParams = req.nextUrl.searchParams;
    const symbol = searchParams.get('symbol');
    const url = `https://valuation-yfinance.vercel.app/annual_income_statement/${symbol}`;

    try {
        const response = await fetch(url, { cache: 'no-store' });
        const data = await response.json();

        if (!data || Object.keys(data).length === 0) {
            return NextResponse.json({ error: 'No data found' }, { status: 404 });
        }

        return NextResponse.json(normalizeIncomeRows(data));
    } catch (error) {
        return NextResponse.json({ error: 'Failed to fetch data' }, { status: 500 });
    }
}
