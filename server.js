import express from 'express'
import cors    from 'cors'

const app  = express()
const PORT = process.env.PORT || 3001

// Use sheet index "1" — works regardless of tab name
const SHEET_URL =
  process.env.SHEET_URL ||
  'https://opensheet.elk.sh/1tl9h9W9P8Xw7C-EsJl8fNJtWSFmbN29Ax2hnf5ivZiI/1'

// ─── CORS ─────────────────────────────────────────────────────────────────────
// ALLOWED_ORIGINS env var: comma-separated list, or "*" for any origin
const rawOrigins = process.env.ALLOWED_ORIGINS || '*'
const corsOptions = {
  origin: rawOrigins === '*'
    ? '*'
    : rawOrigins.split(',').map(o => o.trim()),
  methods: ['GET', 'OPTIONS'],
  allowedHeaders: ['Content-Type'],
}
app.use(cors(corsOptions))
app.options('*', cors(corsOptions))   // pre-flight for all routes
app.use(express.json())

// ─── In-memory cache ──────────────────────────────────────────────────────────
let cache = { data: [], ts: 0 }
const CACHE_TTL_MS = 4_000

// ─── Helper: fetch + normalise ────────────────────────────────────────────────
async function fetchLeadsFromSheet() {
  const response = await fetch(SHEET_URL)
  if (!response.ok) throw new Error(`opensheet.elk.sh returned HTTP ${response.status}`)

  const raw = await response.json()
  return raw.map((row, index) => ({
    id:            `row-${index + 2}`,
    full_name:     row.full_name      || '',
    work_email:    row.work_email     || '',
    phone_number:  row.phone_number   || '',
    company_name:  row.company_name   || '',
    service:       row.service_needed || row.service || '',
    resource_type: row.resource_type  || '',
    hire_timeline: row.hire_timeline  || '',
    platform:      row.platform       || '',
    campaign_name: row.campaign_name  || '',
    status:        row.Status         || row.status || '',
  }))
}

async function getLeads() {
  const now = Date.now()
  if (cache.data.length && now - cache.ts < CACHE_TTL_MS) return cache.data
  const leads = await fetchLeadsFromSheet()
  cache = { data: leads, ts: Date.now() }
  return leads
}

// ─── Routes ───────────────────────────────────────────────────────────────────

// GET /api/leads
app.get('/api/leads', async (req, res) => {
  try {
    const leads = await getLeads()
    res.json({
      leads,
      count:       leads.length,
      lastUpdated: new Date(cache.ts).toISOString(),
      source:      cache.ts === Date.now() ? 'live' : 'cache',
    })
  } catch (err) {
    console.error('[/api/leads]', err.message)
    res.status(502).json({ error: err.message, leads: [] })
  }
})

// GET /api/stats  — pre-computed KPIs for the dashboard
app.get('/api/stats', async (req, res) => {
  try {
    const leads = await getLeads()

    const total          = leads.length
    const newLeads       = leads.filter(l => !l.status?.trim() || l.status?.toLowerCase() === 'new').length
    const interestedLeads = leads.filter(l => l.status?.toLowerCase().includes('interest')).length
    const uniqueCompanies = new Set(leads.map(l => l.company_name?.trim()).filter(Boolean)).size
    const activeCampaigns = new Set(leads.map(l => l.campaign_name?.trim()).filter(Boolean)).size
    const conversionRate  = total ? ((interestedLeads / total) * 100).toFixed(1) : '0.0'

    const platformCounts = {}
    leads.forEach(l => {
      const p = l.platform?.trim()
      if (p) platformCounts[p] = (platformCounts[p] || 0) + 1
    })
    const topPlatform = Object.entries(platformCounts).sort((a, b) => b[1] - a[1])[0]?.[0] || '—'

    res.json({
      total, newLeads, interestedLeads, uniqueCompanies,
      activeCampaigns, conversionRate, topPlatform,
      lastUpdated: new Date(cache.ts).toISOString(),
    })
  } catch (err) {
    console.error('[/api/stats]', err.message)
    res.status(502).json({ error: err.message })
  }
})

// GET /health
app.get('/health', (req, res) => {
  res.json({ status: 'ok', uptime: process.uptime().toFixed(1) + 's', port: PORT })
})

// ─── Start ────────────────────────────────────────────────────────────────────
app.listen(PORT, () => {
  console.log(`\n✅  Lead Dashboard API  →  http://localhost:${PORT}`)
  console.log(`   GET /api/leads  — all leads`)
  console.log(`   GET /api/stats  — pre-computed KPIs`)
  console.log(`   GET /health     — health check\n`)
})
