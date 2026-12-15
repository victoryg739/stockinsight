import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';

/**
 * Damodaran's US industry betas and cost of equity for the FCFE page. Cost of equity
 * is converted from the table's decimal fraction to percent here, at the API boundary.
 *
 * The table's ROE / Dividend Payout / Equity Reinvestment Rate columns are left out on
 * purpose: in Damodaran's Jan 2026 fcffsimpleginzu.xlsx the reinvestment column repeats
 * the payout column for every industry and ROE is implausible (Computers/Peripherals
 * -0.17%), so they can't serve as benchmarks.
 */
export async function GET(req: NextRequest) {
    const industry = req.nextUrl.searchParams.get('industry') || '';
    if (!industry) {
        return NextResponse.json({ error: 'Industry parameter is required' }, { status: 400 });
    }

    try {
        const row = await prisma.xl_industry_averages_us.findUnique({
            where: { industry },
            select: {
                unlevered_beta: true,
                levered_beta: true,
                cost_of_equity: true,
            },
        });
        if (!row) {
            return NextResponse.json({ error: 'No data found for the provided industry' }, { status: 404 });
        }

        const pct = (v: number | null) => (v == null ? null : v * 100);
        return NextResponse.json({
            unleveredBeta: row.unlevered_beta,
            leveredBeta: row.levered_beta,
            costOfEquity: pct(row.cost_of_equity),
        });
    } catch {
        return NextResponse.json({ error: 'Failed to fetch data' }, { status: 500 });
    }
}
