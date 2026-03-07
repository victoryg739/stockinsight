import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';

export async function GET(req: NextRequest) {
    const searchParams = req.nextUrl.searchParams;
    const industry = searchParams.get('industry') || ''; // Ensure industry is a string

    if (!industry) {
        return NextResponse.json({ error: 'Industry parameter is required' }, { status: 400 });
    }

    try {
        const data = await prisma.xl_industry_averages_us.findUnique({
            where: { industry: industry },
        });

        if (!data) {
            return NextResponse.json({ error: 'No data found for the provided industry' }, { status: 404 });
        }
        // Return under the old key name so the frontend needs no changes
        return NextResponse.json({ avg_unlevered_beta: data.unlevered_beta });
    } catch (error) {
        return NextResponse.json({ error: 'Failed to fetch data' }, { status: 500 });
    }
}
