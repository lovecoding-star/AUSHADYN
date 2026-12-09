import { Fragment, Suspense, lazy, useEffect, useMemo, useState } from 'react'
import { Navigate, NavLink, Route, Routes, useNavigate } from 'react-router-dom'
import {
  Activity, AlertTriangle, ArrowRight, Bell, Boxes, Building2, CalendarClock, ChevronDown,
  ChevronLeft, ChevronRight, CircleUserRound, Clock3, Cross, Download,
  LayoutDashboard, Menu, Moon, Route as RouteIcon, Search,
  MapPinned, Settings, Shield, ShieldCheck, Sun, Truck, TrendingUp, X, History, KeyRound, Pencil, Trash2, UserPlus,
  Eye, EyeOff,
} from 'lucide-react'
import './App.css'

const DashboardDemandChart = lazy(() => import('./components/Charts').then(module => ({ default: module.DashboardDemandChart })))
const InventoryHealthChart = lazy(() => import('./components/Charts').then(module => ({ default: module.InventoryHealthChart })))
const FacilityInventoryChart = lazy(() => import('./components/Charts').then(module => ({ default: module.FacilityInventoryChart })))
const PredictionTrendChart = lazy(() => import('./components/Charts').then(module => ({ default: module.PredictionTrendChart })))
const ProcurementChart = lazy(() => import('./components/Charts').then(module => ({ default: module.ProcurementChart })))
const IntelligenceMap = lazy(() => import('./components/IntelligenceMap'))

const API = (import.meta.env.VITE_API_URL || 'http://127.0.0.1:4000/api').replace(/\/$/, '')

function storedToken() {
  return localStorage.getItem('mediguard-token') || sessionStorage.getItem('mediguard-token')
}

function storedRole() {
  return localStorage.getItem('mediguard-role') || sessionStorage.getItem('mediguard-role')
}

// A demo account is defined as the seeded admin@aushadyn.demo address.
// This is used purely for display labelling — backend auth and data access
// remain role-enforced regardless of this flag.
function isDemoEmail(email: string | null | undefined) {
  return email === 'admin@aushadyn.demo'
}

function storedSafetyThreshold() {
  const raw = localStorage.getItem('mediguard-safety-threshold')
  if (raw === null) return 30
  const saved = Number(raw)
  return Number.isFinite(saved) ? Math.min(100, Math.max(0, saved)) : 30
}

function imageFallback(event: React.SyntheticEvent<HTMLImageElement>) {
  const image = event.currentTarget
  if (image.dataset.fallbackApplied) {
    image.style.visibility = 'hidden'
    return
  }
  image.dataset.fallbackApplied = 'true'
  image.src = '/assets/medical-visual-fallback.svg'
}

async function apiRequest<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers)
  if (init.body && !headers.has('Content-Type')) headers.set('Content-Type', 'application/json')
  const token = storedToken()
  if (token) headers.set('Authorization', `Bearer ${token}`)
  let response: Response
  try {
    response = await fetch(`${API}/${path}`, { ...init, headers })
  } catch (requestError) {
    if (requestError instanceof TypeError) {
      throw new Error(`Cannot connect to the API at ${API}. Start the server and configure MongoDB; if it is running, check VITE_API_URL and CORS_ORIGINS.`)
    }
    throw requestError
  }
  const payload: unknown = await response.json().catch(() => null)
  if (!response.ok) {
    if (response.status === 401 && path !== 'auth/login') {
      localStorage.removeItem('mediguard-token')
      localStorage.removeItem('mediguard-role')
      sessionStorage.removeItem('mediguard-token')
      sessionStorage.removeItem('mediguard-role')
      window.dispatchEvent(new Event('mediguard:unauthorized'))
    }
    const message = payload && typeof payload === 'object' && 'error' in payload && typeof payload.error === 'string'
      ? payload.error
      : `Request failed (${response.status})`
    throw new Error(message)
  }
  return payload as T
}

type InventoryRow = {
  id: string; facility_id: string; medicine_id: string; medicine: string; category: string; facility: string; quantity: number
  safety_stock: number; daily_consumption: number; lead_time: number
  supplier: string; status: string
}
type InventoryBatchRow = {
  id: string; inventoryId: string; facilityId: string; facility: string
  medicineId: string; medicine: string; category: string; unit: string
  batchNumber: string; quantityAvailable: number; expiryDate: string
  storageConditions: string; supplier: string
  safetyStockLevel?: number; supplierLeadTime?: number; lastUpdated: string
}
type AuditRow = {
  id: string; action: string; actor: string; occurredAt: string
  changedFields: string[]; before: Record<string, unknown> | null
  after: Record<string, unknown> | null; notes?: string
}
type Prediction = {
  id: string; medicine: string; facility: string; quantity: number
  daily_consumption: number; days: number | null; stockout_date: string | null
  safety_stock: number; lead_time: number; projected: number; risk: string; action: string
  explanation: string
}
type Expiry = {
  id: string; batch: string; medicine: string; facility: string; quantity: number
  expiry_date: string; days_remaining: number; risk: string; eligible: boolean
}
type Proposal = {
  id: string; source: string; destination: string; medicine: string; batch: string
  quantity: number; score: number; status: string; expiry_date: string
  transport_hours: number | null; explanation: string
}
type Notification = { id: string; title: string; message: string; severity: string; read: boolean }
type Facility = {
  id: string; name: string; type: string; location: string; status: string
  address?: string; city?: string; state?: string; postalCode?: string
  stateId?: string | null; districtId?: string | null
  latitude?: number; longitude?: number
  phone?: string; email?: string
}
type FacilityDraft = {
  facilityName: string; facilityType: string; address: string; city: string
  stateId: string; districtId: string; latitude: string; longitude: string
  postalCode: string; phone: string; email: string
  status: 'active' | 'inactive' | 'maintenance'
}
type CurrentUser = { id: string; email: string; fullName: string; role: 'admin' | 'facilityManager'; facilityId: string | null; facilityName: string | null }
type ManagedUser = {
  id: string; fullName: string; email: string; role: 'admin' | 'facilityManager'
  facilityId: string | null; facilityName: string | null; active: boolean; createdAt: string
}
type UserProfile = ManagedUser
type MedicineRecord = {
  id: string; medicineId: string; name: string; genericName: string; category: string
  unit: string; manufacturer: string; minimumStockLevel: number
  safetyStockLevel: number; supplierLeadTime: number
}
type TransferEvent = { action: string; status: string; actor: string; occurredAt: string; notes: string }
type TransferRecord = {
  id: string; transferId: string; recommendationId: string
  source: string; sourceFacilityId: string; destination: string; destinationFacilityId: string
  medicine: string; medicineId: string; sourceBatchId: string | null; sourceBatchNumber: string
  destinationBatchId: string | null; requestedQuantity: number; approvedQuantity: number
  dispatchedQuantity: number; receivedQuantity: number | null
  dispatchReference: string; dispatchNotes: string; discrepancyReason: string
  status: string; requestedAt: string; approvedAt: string | null; rejectedAt: string | null
  dispatchedAt: string | null; receivedAt: string | null; reconciledAt: string | null
  completedAt: string | null; approvedBy: string | null; rejectedBy: string | null
  dispatchedBy: string | null; receivedBy: string | null; completedBy: string | null
  history: TransferEvent[]; notes: string
}
type InventoryTrend = { date: string; actual: number; forecast: number }
type ProcurementRecommendation = {
  id: string; medicine: string; facility: string; quantity: number; required_date: string
  expectedDemand: number; priority: string; status: string; explanation: string
}
type ReportSummary = {
  generated_at: string; facilities: number; medicines: number; inventory_records: number
  total_unexpired_units: number; critical: number; high: number; medium: number
  expiry_risk: number; expired_batches: number
  reportType: string; startDate: string; endDate: string; total: number
  truncated: boolean; rows: Array<Record<string, string | number | null>>
}
type IntelligenceFacility = {
  id: string; facilityId: string; name: string; type: string; address: string
  city: string; state: string; postalCode: string; status: string
  recordStatus: 'verified' | 'unverified' | 'simulated'
  location: { latitude: number; longitude: number } | null
  metrics: {
    totalInventory: number; inventoryRecords: number; medicines: number
    critical: number; high: number; minimumDaysUntilStockout: number | null
    expiringBatches: number; expiringUnits: number; procurementQuantity: number
    procurementRequirements: number; surplusQuantity: number
  }
}
type IntelligenceSummary = {
  pagination: { page: number; limit: number; total: number; pages: number }
  regional: { totalInventory: number; critical: number; high: number; expiringUnits: number; surplusQuantity: number; procurementQuantity: number; redistributionOpportunities: number }
  facilities: IntelligenceFacility[]
}
type IntelligenceComparison = {
  left: { facilities: number; regional: { totalInventory: number; critical: number; high: number; surplusQuantity: number; procurementQuantity: number; redistributionOpportunities: number } }
  right: { facilities: number; regional: { totalInventory: number; critical: number; high: number; surplusQuantity: number; procurementQuantity: number; redistributionOpportunities: number } }
}
type IntelligenceDetail = {
  facility: IntelligenceFacility
  medicines: Array<{
    medicineId: string; medicine: string; genericName: string; unit: string
    currentStock: number; expiredStock: number; dailyDemand: number
    daysUntilStockout: number | null; stockoutDate: string | null; risk: string
    explanation: string; batches: Array<{ id: string; batchNumber: string; quantityAvailable: number; expiryDate: string }>
  }>
  procurement: Array<{ id: string; medicineId: string; quantity: number; status: string; requiredDate: string | null; explanation: string }>
  redistribution: Array<{ id: string; sourceFacilityId: string; destinationFacilityId: string; medicineId: string; quantity: number; status: string; explanation: string }>
}

function useData<T>(path: string) {
  const [revision, setRevision] = useState(0)
  const requestKey = `${path}:${revision}`
  const [result, setResult] = useState<{ key: string; data: T[]; loading: boolean; error: string }>({
    key: '',
    data: [],
    loading: true,
    error: '',
  })
  useEffect(() => {
    let active = true
    const key = `${path}:${revision}`
    apiRequest<T[]>(path)
      .then(data => { if (active) setResult({ key, data, loading: false, error: '' }) })
      .catch(requestError => { if (active) setResult({ key, data: [], loading: false, error: requestError instanceof Error ? requestError.message : 'Could not load data' }) })
    return () => { active = false }
  }, [path, revision])
  const current = result.key === requestKey
  return {
    data: current ? result.data : [],
    loading: !current || result.loading,
    error: current ? result.error : '',
    reload: () => setRevision(value => value + 1),
  }
}

function useOptionalData<T>(path: string | null) {
  const [result, setResult] = useState<{ key: string; data: T[]; loading: boolean; error: string }>({ key: '', data: [], loading: false, error: '' })
  useEffect(() => {
    if (!path) return
    let active = true
    apiRequest<T[]>(path)
      .then(data => { if (active) setResult({ key: path, data, loading: false, error: '' }) })
      .catch(error => { if (active) setResult({ key: path, data: [], loading: false, error: error instanceof Error ? error.message : 'Could not load data' }) })
    return () => { active = false }
  }, [path])
  return {
    data: result.key === path ? result.data : [],
    loading: Boolean(path) && (result.key !== path || result.loading),
    error: result.key === path ? result.error : '',
  }
}

function useOptionalResource<T>(path: string | null) {
  const [result, setResult] = useState<{ key: string; data: T | null; loading: boolean; error: string }>({ key: '', data: null, loading: false, error: '' })
  useEffect(() => {
    if (!path) return
    let active = true
    apiRequest<T>(path)
      .then(data => { if (active) setResult({ key: path, data, loading: false, error: '' }) })
      .catch(error => { if (active) setResult({ key: path, data: null, loading: false, error: error instanceof Error ? error.message : 'Could not load data' }) })
    return () => { active = false }
  }, [path])
  return {
    data: result.key === path ? result.data : null,
    loading: Boolean(path) && (result.key !== path || result.loading),
    error: result.key === path ? result.error : '',
  }
}

function useResource<T>(path: string) {
  const [revision, setRevision] = useState(0)
  const requestKey = `${path}:${revision}`
  const [result, setResult] = useState<{ key: string; data: T | null; loading: boolean; error: string }>({
    key: '',
    data: null,
    loading: true,
    error: '',
  })
  useEffect(() => {
    let active = true
    const key = `${path}:${revision}`
    apiRequest<T>(path)
      .then(data => { if (active) setResult({ key, data, loading: false, error: '' }) })
      .catch(requestError => { if (active) setResult({ key, data: null, loading: false, error: requestError instanceof Error ? requestError.message : 'Could not load data' }) })
    return () => { active = false }
  }, [path, revision])
  const current = result.key === requestKey
  return {
    data: current ? result.data : null,
    loading: !current || result.loading,
    error: current ? result.error : '',
    reload: () => setRevision(value => value + 1),
  }
}

function Logo({ compact = false }: { compact?: boolean }) {
  return (
    <div className="brand">
      <div className="brand-mark"><Shield size={25} strokeWidth={2} /><Cross className="brand-cross" size={10} strokeWidth={3} /><span /></div>
      {!compact && <div><strong>AUSHADYN</strong><small>Smarter Supply. Safer Care.</small></div>}
    </div>
  )
}

function HomePage() {
  const navigate = useNavigate()
  const [mobileOpen, setMobileOpen] = useState(false)
  const openDashboard = () => {
    navigate(storedToken() ? '/overview' : '/login')
  }
  return (
    <main className="landing-page">
      <header className="landing-header">
        <NavLink to="/" className="landing-brand" aria-label="AUSHADYN home"><Logo /></NavLink>
        <button className="landing-menu" onClick={() => setMobileOpen(v => !v)} aria-label={mobileOpen ? 'Close navigation' : 'Open navigation'}>
          {mobileOpen ? <X size={21} /> : <Menu size={21} />}
        </button>
        <nav className={`landing-nav${mobileOpen ? ' is-open' : ''}`} aria-label="Main navigation">
          <a href="#intelligence" onClick={() => setMobileOpen(false)}>Intelligence</a>
          <a href="#platform" onClick={() => setMobileOpen(false)}>Platform</a>
          <NavLink to="/login" onClick={() => setMobileOpen(false)}>Sign in</NavLink>
          <button className="landing-nav-cta" onClick={openDashboard}>Explore dashboard <ArrowRight size={15} /></button>
        </nav>
      </header>

      <section className="landing-hero">
        <div className="landing-hero-photo" role="img" aria-label="Colourful shelves of medicines in a pharmacy" />
        <div className="landing-hero-content">
          <div className="landing-eyebrow"><span /> AUSHADYN · SMARTER SUPPLY. SAFER CARE.</div>
          <h1>Prevent medicine shortages <span>before they happen.</span></h1>
          <p>Bring demand signals, stock levels and expiry timelines into one clear view—so healthcare teams can make better-informed supply decisions.</p>
          <div className="landing-hero-actions">
            <button className="landing-primary" onClick={openDashboard}>Explore dashboard <ArrowRight size={17} /></button>
            <a className="landing-secondary" href="#intelligence">Discover intelligence <ChevronRight size={17} /></a>
          </div>
          <div className="landing-trust"><ShieldCheck size={16} /><span>Decision support for people—not a substitute for human review</span></div>
        </div>
        <div className="hero-insight-card hero-insight-top"><span className="hero-insight-icon"><Activity size={17} /></span><div><small>DEMAND OUTLOOK</small><strong>Forecast with context</strong><em>Consumption · lead time · safety stock</em></div></div>
        <div className="hero-insight-card hero-insight-bottom"><span className="hero-insight-icon teal"><Boxes size={17} /></span><div><small>NETWORK VIEW</small><strong>Inventory, connected</strong><em>Illustrative demo workspace</em></div></div>
        <div className="landing-hero-caption">Medicine shelf photo · Wilfredor / Wikimedia Commons (CC0)</div>
      </section>

      <section className="landing-intro" id="intelligence">
        <div className="landing-section-kicker">A clearer picture of supply</div>
        <div className="landing-intro-row"><h2>Make the next supply decision<br />with the whole picture.</h2><p>AUSHADYN brings operational signals together in a practical workspace: where stock is available, where risk is rising, and what options deserve a closer look.</p></div>
        <div className="landing-pillar-row">
          <div><span className="pillar-icon blue"><TrendingUp size={19} /></span><strong>See risk sooner</strong><p>Review transparent stockout forecasts based on available inventory and consumption assumptions.</p></div>
          <div><span className="pillar-icon violet"><CalendarClock size={19} /></span><strong>Act before expiry</strong><p>Surface batches approaching expiry to support timely, locally appropriate review.</p></div>
          <div><span className="pillar-icon green"><Truck size={19} /></span><strong>Explore options</strong><p>Compare potential supply movements while preserving safety-stock constraints.</p></div>
        </div>
      </section>

      <section className="landing-platform" id="platform">
        <div className="landing-platform-copy">
          <div className="landing-section-kicker">Designed for real workflows</div>
          <h2>From scattered stock data to a more coordinated view.</h2>
          <p>Explore a simulated supply network with clear signals, practical recommendations and human approval built into the workflow.</p>
          <button className="landing-primary" onClick={openDashboard}>Enter the demo workspace <ArrowRight size={17} /></button>
          <div className="landing-demo-note"><span className="status-dot" /> Demonstration data · no patient records</div>
        </div>
        <div className="landing-platform-photo">
          <img src="/assets/medical-supply-warehouse.jpg" alt="Medical supplies arranged in warehouse shelving" loading="lazy" onError={imageFallback} />
          <div className="platform-photo-card"><span className="photo-card-mark"><RouteIcon size={17} /></span><div><small>SUPPLY NETWORK</small><strong>Review the route before the move</strong></div><ArrowRight size={16} /></div>
          <span className="photo-credit-chip">NATO Training Mission-Afghanistan · CC BY-SA 2.0</span>
        </div>
      </section>

      <section className="landing-capabilities">
        <div className="landing-capabilities-heading"><div><div className="landing-section-kicker">One connected workspace</div><h2>Useful signals. Thoughtful actions.</h2></div><p>Each view is built around a practical supply question—not another chart for its own sake.</p></div>
        <div className="landing-feature-grid">
          <article className="landing-feature-card feature-stock">
            <img src="/assets/pharmacy-medicine-shelves.jpg" alt="Rows of medicines arranged on pharmacy shelves" loading="lazy" onError={imageFallback} />
            <div className="feature-card-copy"><span>01 · INVENTORY</span><h3>Know what is on hand.</h3><p>Compare medicine availability and stock health across facilities.</p></div>
          </article>
          <article className="landing-feature-card feature-team">
            <img src="/assets/healthcare-pharmacy-team.jpg" alt="Healthcare team members discussing care in a hospital" loading="lazy" onError={imageFallback} />
            <div className="feature-card-copy"><span>02 · DECISION SUPPORT</span><h3>Keep people in the loop.</h3><p>Review explainable signals before acting on a recommendation.</p></div>
          </article>
          <article className="landing-feature-card feature-flow">
            <img src="/assets/medical-supply-warehouse.jpg" alt="Medical supply stock stored on warehouse shelves" loading="lazy" onError={imageFallback} />
            <div className="feature-card-copy"><span>03 · REDISTRIBUTION</span><h3>Explore safer options.</h3><p>Assess potential transfers with lead-time and safety stock in view.</p></div>
          </article>
        </div>
      </section>

      <section className="landing-final-cta">
        <div><span className="landing-section-kicker">AUSHADYN · demo environment</span><h2>Build a more resilient medicine supply network.</h2><p>See how the workspace brings inventory, forecasts and recommendations together.</p></div>
        <button className="landing-primary" onClick={openDashboard}>Explore the dashboard <ArrowRight size={17} /></button>
      </section>
      <footer className="landing-footer"><NavLink to="/" className="landing-brand"><Logo /></NavLink><span>Illustrative decision support · Human review required</span><NavLink to="/login">Demo sign in</NavLink></footer>
    </main>
  )
}

function AuthFrame({ children }: { children: React.ReactNode }) {
  return (
    <main className="login-page">
      <section className="login-brand">
        <img className="login-brand-image" src="/assets/healthcare-pharmacy-team.jpg" alt="Healthcare professionals working together in a hospital" onError={imageFallback} />
        <div className="login-brand-inner">
          <Logo />
          <h1>Smarter Supply.<br /><span>Safer Care.</span></h1>
          <p>AI-Powered Medicine Supply Intelligence.</p>
          <div className="auth-visual-cards">
            <div><Activity size={18} /><span><small>DEMAND OUTLOOK</small><strong>Plan with context</strong></span></div>
            <div><ShieldCheck size={18} /><span><small>HUMAN REVIEW</small><strong>Decisions stay yours</strong></span></div>
          </div>
        </div>
      </section>
      <section className="login-panel">{children}</section>
    </main>
  )
}

function Login() {
  const navigate = useNavigate()
  const [loading, setLoading] = useState(false)
  const [email, setEmail] = useState('admin@aushadyn.demo')
  const [password, setPassword] = useState('')
  const [passwordVisible, setPasswordVisible] = useState(false)
  const [remember, setRemember] = useState(true)
  const [error, setError] = useState('')
  const enter = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setLoading(true)
    setError('')
    try {
      const result = await apiRequest<{ token: string; user: { role: string } }>('auth/login', {
        method: 'POST',
        body: JSON.stringify({ email, password }),
      })
      localStorage.removeItem('mediguard-token')
      localStorage.removeItem('mediguard-role')
      sessionStorage.removeItem('mediguard-token')
      sessionStorage.removeItem('mediguard-role')
      const store = remember ? localStorage : sessionStorage
      store.setItem('mediguard-token', result.token)
      store.setItem('mediguard-role', result.user.role)
      navigate('/overview')
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'Sign-in failed')
    } finally {
      setLoading(false)
    }
  }
  return (
    <AuthFrame>
        <div className="login-card">
          <div className="login-mobile-logo"><Logo /></div>
          <div className="eyebrow">SECURE DEMO ACCESS</div>
          <h2>Welcome Back</h2>
          <p>Your intelligent healthcare supply dashboard awaits.</p>
          <form onSubmit={enter}>
            <label>Email address<input type="email" autoComplete="username" value={email} onChange={event => setEmail(event.target.value)} required /></label>
            <label>Password<span className="password-field"><input type={passwordVisible ? 'text' : 'password'} autoComplete="current-password" value={password} onChange={event => setPassword(event.target.value)} required /><button className="password-toggle" type="button" onClick={() => setPasswordVisible(value => !value)}>{passwordVisible ? 'Hide' : 'Show'}</button></span></label>
            <div className="auth-options"><label className="remember-option"><input type="checkbox" checked={remember} onChange={event => setRemember(event.target.checked)} /> Remember me</label><NavLink to="/forgot-password">Forgot password?</NavLink></div>
            {error && <div className="form-error" role="alert">{error}</div>}
            <button className="primary full" type="submit" disabled={loading}>
              {loading ? 'Signing in...' : 'Sign In'}
            </button>
          </form>
          <p className="auth-switch">New to AUSHADYN? <NavLink to="/register">Create an account</NavLink></p>
          <small className="disclaimer">Demonstration environment. No real patient or clinical data.</small>
        </div>
    </AuthFrame>
  )
}

function Register() {
  const navigate = useNavigate()
  const facilities = useData<{ id: string; name: string }>('auth/facilities')
  const [fullName, setFullName] = useState('')
  const [email, setEmail] = useState('')
  const [facilityId, setFacilityId] = useState('')
  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [success, setSuccess] = useState('')
  const submit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setError('')
    setSuccess('')
    if (password !== confirmPassword) {
      setError('Passwords do not match.')
      return
    }
    setBusy(true)
    try {
      await apiRequest('auth/register', { method: 'POST', body: JSON.stringify({ fullName, email, password, facilityId }) })
      setSuccess('Account created. Sign in with your new credentials.')
      setTimeout(() => navigate('/login'), 900)
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'Account could not be created')
    } finally {
      setBusy(false)
    }
  }
  return (
    <AuthFrame>
      <div className="login-card auth-card">
        <div className="login-mobile-logo"><Logo /></div>
        <div className="eyebrow">CREATE YOUR ACCOUNT</div>
        <h2>Join AUSHADYN</h2>
        <p>Set up a facility workspace account.</p>
        <form onSubmit={submit}>
          <label>Full name<input autoComplete="name" value={fullName} onChange={event => setFullName(event.target.value)} minLength={2} maxLength={120} required /></label>
          <label>Email address<input type="email" autoComplete="email" value={email} onChange={event => setEmail(event.target.value)} required /></label>
          <label>Healthcare facility<select value={facilityId} onChange={event => setFacilityId(event.target.value)} required><option value="">{facilities.loading ? 'Loading facilities...' : 'Select facility'}</option>{facilities.data.map(facility => <option key={facility.id} value={facility.id}>{facility.name}</option>)}</select></label>
          {(facilities.error || (!facilities.loading && !facilities.data.length)) && (
            <div className="form-error registration-facility-error" role="alert">
              <span>{facilities.error || 'No active facilities are configured. An administrator must provision a facility before registration can continue.'}</span>
              <button className="secondary" type="button" onClick={facilities.reload} disabled={facilities.loading}>Retry loading facilities</button>
            </div>
          )}
          <label>Role<select value="facilityManager" disabled><option value="facilityManager">Facility Manager</option><option value="admin" disabled>Administrator (provisioned by administrator)</option></select></label>
          <label>Password<input type="password" autoComplete="new-password" value={password} onChange={event => setPassword(event.target.value)} minLength={12} required /></label>
          <label>Confirm password<input type="password" autoComplete="new-password" value={confirmPassword} onChange={event => setConfirmPassword(event.target.value)} minLength={12} required /></label>
          {error && <div className="form-error" role="alert">{error}</div>}
          {success && <div className="form-success" role="status">{success}</div>}
          <button className="primary full" type="submit" disabled={busy || facilities.loading || !facilities.data.length}>{busy ? 'Creating account...' : 'Register'}</button>
        </form>
        <p className="auth-security-note">Administrator accounts are provisioned securely by your network administrator.</p>
        <p className="auth-switch">Already registered? <NavLink to="/login">Sign in</NavLink></p>
      </div>
    </AuthFrame>
  )
}

function ForgotPassword() {
  const [step, setStep] = useState<'email' | 'otp' | 'password' | 'success'>('email')
  const [email, setEmail] = useState('')
  const [otp, setOtp] = useState('')
  const [resetToken, setResetToken] = useState('')
  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [showConfirmPassword, setShowConfirmPassword] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [otpExpiresAt, setOtpExpiresAt] = useState<number | null>(null)
  const [resendAvailableAt, setResendAvailableAt] = useState<number | null>(null)
  const [now, setNow] = useState(0)

  useEffect(() => {
    if (step !== 'otp') return
    const timer = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(timer)
  }, [step])

  const secondsLeft = otpExpiresAt ? Math.max(0, Math.ceil((otpExpiresAt - now) / 1000)) : 0
  const resendSecondsLeft = resendAvailableAt ? Math.max(0, Math.ceil((resendAvailableAt - now) / 1000)) : 0
  const formatCountdown = (seconds: number) => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`

  const requestOtp = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setError('')
    setMessage('')
    setBusy(true)
    try {
      const result = await apiRequest<{ message: string; expiresInSeconds: number; resendAfterSeconds: number }>('auth/password-reset/request', {
        method: 'POST',
        body: JSON.stringify({ email }),
      })
      setMessage(result.message)
      setOtp('')
      setResetToken('')
      const requestedAt = Date.now()
      setOtpExpiresAt(requestedAt + result.expiresInSeconds * 1000)
      setResendAvailableAt(requestedAt + result.resendAfterSeconds * 1000)
      setNow(requestedAt)
      setStep('otp')
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'Password recovery is unavailable')
    } finally {
      setBusy(false)
    }
  }

  const resendOtp = async () => {
    setError('')
    setMessage('')
    setBusy(true)
    try {
      const result = await apiRequest<{ message: string; expiresInSeconds: number; resendAfterSeconds: number }>('auth/password-reset/resend', {
        method: 'POST',
        body: JSON.stringify({ email }),
      })
      setMessage(result.message)
      setOtp('')
      const requestedAt = Date.now()
      setOtpExpiresAt(requestedAt + result.expiresInSeconds * 1000)
      setResendAvailableAt(requestedAt + result.resendAfterSeconds * 1000)
      setNow(requestedAt)
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'A new code could not be requested')
    } finally {
      setBusy(false)
    }
  }

  const verifyOtp = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setError('')
    setMessage('')
    setBusy(true)
    try {
      const result = await apiRequest<{ resetToken: string }>('auth/password-reset/verify', {
        method: 'POST',
        body: JSON.stringify({ email, otp }),
      })
      setResetToken(result.resetToken)
      setOtp('')
      setStep('password')
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'Verification failed')
    } finally {
      setBusy(false)
    }
  }

  const resetPassword = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setError('')
    setMessage('')
    if (password !== confirmPassword) {
      setError('Passwords do not match.')
      return
    }
    setBusy(true)
    try {
      await apiRequest('auth/password-reset/confirm', {
        method: 'POST',
        body: JSON.stringify({ resetToken, password }),
      })
      setPassword('')
      setConfirmPassword('')
      setResetToken('')
      setStep('success')
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'Password could not be updated')
    } finally {
      setBusy(false)
    }
  }

  return (
    <AuthFrame>
      <div className="login-card auth-card">
        <div className="login-mobile-logo"><Logo /></div>
        <div className="eyebrow">ACCOUNT RECOVERY</div>
        {step === 'email' && <>
          <h2>Forgot password?</h2>
          <p>Enter the email address associated with your AUSHADYN account.</p>
          <form onSubmit={requestOtp}>
            <label>Email address<input type="email" autoComplete="email" value={email} onChange={event => setEmail(event.target.value)} maxLength={254} required /></label>
            {error && <div className="form-error" role="alert">{error}</div>}
            <button className="primary full" type="submit" disabled={busy}>{busy ? 'Sending code...' : 'Send verification code'}</button>
          </form>
          <p className="auth-switch"><NavLink to="/login">Back to sign in</NavLink></p>
        </>}
        {step === 'otp' && <>
          <h2>Check your email</h2>
          <p>Enter the six-digit verification code for <strong>{email}</strong>.</p>
          {message && <div className="form-success" role="status">{message}</div>}
          <form onSubmit={verifyOtp}>
            <label>Verification code<input className="otp-input" type="text" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} value={otp} onChange={event => setOtp(event.target.value.replace(/\D/g, '').slice(0, 6))} aria-label="Six-digit verification code" required /></label>
            <p className="auth-countdown" aria-live="polite">
              {secondsLeft ? <>Code expires in <strong>{formatCountdown(secondsLeft)}</strong></> : <strong>This code has expired. Request a new one.</strong>}
            </p>
            {error && <div className="form-error" role="alert">{error}</div>}
            <button className="primary full" type="submit" disabled={busy || otp.length !== 6 || secondsLeft === 0}>{busy ? 'Verifying...' : 'Verify code'}</button>
          </form>
          <button className="text-button auth-resend" type="button" onClick={resendOtp} disabled={busy || resendSecondsLeft > 0}>
            {resendSecondsLeft > 0 ? `Resend code in ${formatCountdown(resendSecondsLeft)}` : 'Resend code'}
          </button>
          <p className="auth-switch"><NavLink to="/login">Back to sign in</NavLink></p>
        </>}
        {step === 'password' && <>
          <h2>Set a new password</h2>
          <p>Choose a password with at least 12 characters.</p>
          <form onSubmit={resetPassword}>
            <label>New password<span className="password-control"><input type={showPassword ? 'text' : 'password'} autoComplete="new-password" value={password} onChange={event => setPassword(event.target.value)} minLength={12} maxLength={256} required /><button type="button" onClick={() => setShowPassword(value => !value)} aria-label={showPassword ? 'Hide new password' : 'Show new password'}>{showPassword ? <EyeOff size={17} /> : <Eye size={17} />}</button></span></label>
            <label>Confirm new password<span className="password-control"><input type={showConfirmPassword ? 'text' : 'password'} autoComplete="new-password" value={confirmPassword} onChange={event => setConfirmPassword(event.target.value)} minLength={12} maxLength={256} required /><button type="button" onClick={() => setShowConfirmPassword(value => !value)} aria-label={showConfirmPassword ? 'Hide confirmation password' : 'Show confirmation password'}>{showConfirmPassword ? <EyeOff size={17} /> : <Eye size={17} />}</button></span></label>
            {error && <div className="form-error" role="alert">{error}</div>}
            <button className="primary full" type="submit" disabled={busy || !resetToken}>{busy ? 'Updating password...' : 'Reset password'}</button>
          </form>
        </>}
        {step === 'success' && <>
          <div className="recovery-success-icon"><ShieldCheck size={24} /></div>
          <h2>Password updated</h2>
          <p>Your password has been changed. Sign in with your new password to continue.</p>
          <NavLink className="primary full recovery-login-link" to="/login">Return to sign in</NavLink>
        </>}
      </div>
    </AuthFrame>
  )
}

function Shell() {
  const [mobileOpen, setMobileOpen] = useState(false)
  const [theme, setTheme] = useState<'light' | 'dark'>(() => (localStorage.getItem('theme') as 'light' | 'dark') || 'light')
  const [notificationsOpen, setNotificationsOpen] = useState(false)
  const [profileOpen, setProfileOpen] = useState(false)
  const navigate = useNavigate()
  const notifications = useData<Notification>('notifications')
  const identity = useResource<CurrentUser>('auth/me')
  const initials = (identity.data?.fullName || identity.data?.email || 'MG').trim().split(/[\s._-]+/).filter(Boolean).slice(0, 2).map(part => part[0].toUpperCase()).join('')
  const isDemo = isDemoEmail(identity.data?.email)
  // A real user with no facilities yet sees the onboarding screen on /overview
  const inventory = useData<InventoryRow>('inventory')
  const hasData = inventory.data.length > 0 || isDemo

  useEffect(() => {
    document.documentElement.dataset.theme = theme
    localStorage.setItem('theme', theme)
  }, [theme])

  useEffect(() => {
    const handleUnauthorized = () => navigate('/login', { replace: true })
    window.addEventListener('mediguard:unauthorized', handleUnauthorized)
    return () => window.removeEventListener('mediguard:unauthorized', handleUnauthorized)
  }, [navigate])

  const nav = [
    { to: '/overview', label: 'Dashboard', icon: LayoutDashboard },
    { to: '/india-intelligence', label: 'India Intelligence', icon: MapPinned },
    { to: '/inventory', label: 'Inventory', icon: Boxes },
    { to: '/predictions', label: 'Predictions', icon: Activity },
    { to: '/redistribution', label: 'Redistribution', icon: RouteIcon },
    { to: '/reports', label: 'Reports', icon: Download },
  ]
  const moreNav = [
    { to: '/facilities', label: 'Facilities', icon: Building2 },
    { to: '/expiry', label: 'Expiry Intelligence', icon: CalendarClock },
    { to: '/procurement', label: 'Procurement', icon: Truck },
    { to: '/transfers', label: 'Transfer history', icon: History },
    { to: '/insights', label: 'AI Insights', icon: TrendingUp },
    { to: '/settings', label: 'Settings', icon: Settings },
    ...(storedRole() === 'admin' ? [{ to: '/users', label: 'User management', icon: UserPlus }] : []),
  ]

  const logout = () => {
    localStorage.removeItem('mediguard-token')
    localStorage.removeItem('mediguard-role')
    sessionStorage.removeItem('mediguard-token')
    sessionStorage.removeItem('mediguard-role')
    navigate('/login')
  }

  return (
    <div className="app-shell">
      <main className="main">
        <header className="topbar">
          <button className="mobile-menu" onClick={() => setMobileOpen(v => !v)} aria-label={mobileOpen ? 'Close menu' : 'Open menu'}>
            {mobileOpen ? <X /> : <Menu />}
          </button>
          <NavLink to="/overview" className="topbar-brand"><Logo /></NavLink>
          <nav className="desktop-nav" aria-label="Main navigation">
            {nav.map(({ to, label }) => <NavLink key={to} to={to}>{label}</NavLink>)}
            <div className="more-menu">
              <button onClick={() => setMobileOpen(v => !v)} aria-expanded={mobileOpen}>More <ChevronDown size={14} /></button>
            </div>
          </nav>
          <div className="top-actions">
            <button className="icon-button" onClick={() => setTheme(theme === 'light' ? 'dark' : 'light')} aria-label="Toggle theme">
              {theme === 'light' ? <Moon size={18} /> : <Sun size={18} />}
            </button>
            {isDemo && (
              <span className="demo-banner-pill"><span />DEMO</span>
            )}
            <button className="icon-button notification-button" onClick={() => setNotificationsOpen(v => !v)} aria-label="Notifications">
              <Bell size={18} /><span>{notifications.data.filter(n => !n.read).length}</span>
            </button>
            <button className="top-profile" onClick={() => setProfileOpen(v => !v)} aria-label="User profile" aria-expanded={profileOpen}>{initials}</button>
          </div>
        </header>
        {(mobileOpen || profileOpen) && <button className="menu-backdrop" onClick={() => { setMobileOpen(false); setProfileOpen(false) }} aria-label="Close menu" />}
        {mobileOpen && (
          <nav className="desktop-more-panel" aria-label="Additional navigation">
            {moreNav.map(({ to, label, icon: Icon }) => <NavLink key={to} to={to} onClick={() => setMobileOpen(false)}><Icon size={16} />{label}</NavLink>)}
          </nav>
        )}
        {mobileOpen && (
          <nav className="mobile-nav" aria-label="Mobile navigation">
            {[...nav, ...moreNav].map(({ to, label, icon: Icon }) => (
              <NavLink key={to} to={to} onClick={() => setMobileOpen(false)}>
                <Icon size={18} /><span>{label}</span><ChevronRight size={16} />
              </NavLink>
            ))}
            <div className="mobile-system"><span className="status-dot" /> System operational</div>
          </nav>
        )}
        {profileOpen && (
          <div className="profile-menu">
            <div className="profile-menu-user"><span className="avatar">{initials}</span><div><strong>{identity.data?.fullName || identity.data?.email || 'Signed-in user'}</strong><small>{identity.data?.role === 'admin' ? 'Network administrator' : identity.data?.facilityName || 'Facility manager'}</small></div></div>
            <NavLink to="/profile" onClick={() => setProfileOpen(false)}><CircleUserRound size={16} /> View profile</NavLink>
            <button onClick={() => { setProfileOpen(false); logout() }}><CircleUserRound size={16} /> Sign out</button>
          </div>
        )}
        {notificationsOpen && (
          <div className="notification-panel">
            <div className="panel-heading"><strong>Notifications</strong><button onClick={() => setNotificationsOpen(false)}><X size={16} /></button></div>
            {notifications.error && <div className="notification-message" role="alert">{notifications.error}</div>}
            {!notifications.error && !notifications.data.length && <div className="notification-message">No notifications to display.</div>}
            {notifications.data.slice(0, 5).map(n => (
              <div className="notification-row" key={n.id}><span className={`notice-icon ${n.severity}`}><AlertTriangle size={15} /></span><div><strong>{n.title}</strong><small>{n.message}</small></div></div>
            ))}
          </div>
        )}
        <div className="content">
          <Routes>
            <Route path="/overview" element={!isDemo && identity.data && !hasData && !inventory.loading ? <OnboardingScreen user={identity.data} /> : <Overview />} />
            <Route path="/india-intelligence" element={<IndiaIntelligence />} />
            <Route path="/facilities" element={<Facilities />} />
            <Route path="/inventory" element={<Inventory />} />
            <Route path="/users" element={storedRole() === 'admin' ? <UsersPage /> : <Navigate to="/overview" replace />} />
            <Route path="/profile" element={<ProfilePage />} />
            <Route path="/predictions" element={<Predictions />} />
            <Route path="/expiry" element={<Expiry />} />
            <Route path="/redistribution" element={<Redistribution />} />
            <Route path="/transfers" element={<TransferHistory />} />
            <Route path="/procurement" element={<Procurement />} />
            <Route path="/insights" element={<Insights />} />
            <Route path="/reports" element={<Reports />} />
            <Route path="/settings" element={<SettingsPage />} />
            <Route path="*" element={<Navigate to="/overview" replace />} />
          </Routes>
        </div>
      </main>
    </div>
  )
}

function PageHeader({ title, description, action }: { title: string; description: string; action?: React.ReactNode }) {
  return <div className="page-header"><div><h1>{title}</h1><p>{description}</p></div>{action}</div>
}

function PhotoFeature({ image, alt, label, title, description, to, action }: { image: string; alt: string; label: string; title: string; description: string; to: string; action: string }) {
  return (
    <section className="photo-feature">
      <img src={image} alt={alt} loading="lazy" onError={imageFallback} />
      <div className="photo-feature-shade" />
      <div className="photo-feature-copy"><span>{label}</span><h2>{title}</h2><p>{description}</p></div>
      <NavLink to={to} className="photo-feature-link">{action}<ArrowRight size={15} /></NavLink>
    </section>
  )
}

function StatusBadge({ status }: { status: string }) {
  return <span className={`status-badge ${status.toLowerCase().replaceAll(' ', '-')}`}>{status}</span>
}

function Loading({ text = 'Loading intelligence...' }: { text?: string }) {
  return <div className="loading"><span /><p>{text}</p></div>
}

function DataError({ message, retry }: { message: string; retry?: () => void }) {
  return <div className="dashboard-error" role="alert"><AlertTriangle size={20} /><div><strong>Supply data is unavailable</strong><p>{message}</p>{retry && <button className="secondary data-retry" onClick={retry}>Try again</button>}</div></div>
}

function EmptyState({ message }: { message: string }) {
  return <div className="empty-state"><Boxes size={20} /><p>{message}</p></div>
}

function Facilities() {
  const { data, loading, error, reload } = useData<Facility>('facilities')
  const [editing, setEditing] = useState<Facility | null>(null)
  const [formOpen, setFormOpen] = useState(false)
  const [draft, setDraft] = useState<FacilityDraft>({
    facilityName: '', facilityType: '', address: '', city: '',
    stateId: '', districtId: '', latitude: '', longitude: '',
    postalCode: '', phone: '', email: '', status: 'active',
  })
  const [saving, setSaving] = useState(false)
  const [actionError, setActionError] = useState('')
  const canManage = storedRole() === 'admin'

  const openForm = (facility?: Facility) => {
    setEditing(facility || null)
    setFormOpen(true)
    setDraft({
      facilityName: facility?.name || '',
      facilityType: facility?.type || '',
      address: facility?.address || '',
      city: facility?.city || facility?.location || '',
      stateId: facility?.stateId || '',
      districtId: facility?.districtId || '',
      latitude: facility?.latitude === undefined ? '' : String(facility.latitude),
      longitude: facility?.longitude === undefined ? '' : String(facility.longitude),
      postalCode: facility?.postalCode || '',
      phone: facility?.phone || '',
      email: facility?.email || '',
      status: (facility?.status as FacilityDraft['status']) || 'active',
    })
    setActionError('')
  }

  const save = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setActionError('')
    const hasLatitude = draft.latitude.trim() !== ''
    const hasLongitude = draft.longitude.trim() !== ''
    if (hasLatitude !== hasLongitude) {
      setActionError('Enter both latitude and longitude to place this facility on the map.')
      return
    }
    const latitude = hasLatitude ? Number(draft.latitude) : undefined
    const longitude = hasLongitude ? Number(draft.longitude) : undefined
    if (hasLatitude && (!Number.isFinite(latitude) || !Number.isFinite(longitude))) {
      setActionError('Enter valid latitude and longitude values.')
      return
    }
    setSaving(true)
    const body = {
      facilityName: draft.facilityName,
      facilityType: draft.facilityType,
      address: draft.address,
      city: draft.city,
      stateId: draft.stateId,
      districtId: draft.districtId || null,
      postalCode: draft.postalCode,
      ...(hasLatitude ? { latitude, longitude } : {}),
      contactInformation: { phone: draft.phone, email: draft.email },
      status: draft.status,
    }
    try {
      await apiRequest(editing ? `facilities/${editing.id}` : 'facilities', {
        method: editing ? 'PUT' : 'POST',
        body: JSON.stringify(body),
      })
      setFormOpen(false)
      setEditing(null)
      await reload()
    } catch (requestError) {
      setActionError(requestError instanceof Error ? requestError.message : 'Facility could not be saved')
    } finally {
      setSaving(false)
    }
  }

  if (loading) return <Loading text="Loading healthcare facilities..." />
  if (error) return <DataError message={error} retry={reload} />

  return (
    <div className="page-enter">
      <PageHeader
        title="Healthcare Facilities"
        description={canManage ? 'Maintain facility details and availability for the supply network.' : 'View the healthcare facility assigned to your account.'}
        action={canManage && <button className="primary" onClick={() => openForm()}><Building2 size={16} /> Add facility</button>}
      />
      {!data.length
        ? <section className="card"><EmptyState message="No facilities are available. An administrator can add an active facility to enable registration and inventory workflows." /></section>
        : <div className="facility-grid">{data.map(facility => (
          <section className="card facility-card" key={facility.id}>
            <div className="facility-card-heading">
              <span className="facility-icon"><Building2 size={19} /></span>
              <div><h2>{facility.name}</h2><p>{facility.type}</p></div>
              <StatusBadge status={facility.status} />
            </div>
            <dl>
              <div><dt>Address</dt><dd>{[facility.address, facility.city || facility.location, facility.state, facility.postalCode].filter(Boolean).join(', ') || 'Not provided'}</dd></div>
              <div><dt>Contact</dt><dd>{[facility.phone, facility.email].filter(Boolean).join(' · ') || 'Not provided'}</dd></div>
            </dl>
            {canManage && <button className="secondary" onClick={() => openForm(facility)}>Edit facility</button>}
          </section>
        ))}</div>}
      {formOpen && (
        <div className="modal-backdrop" role="presentation" onClick={() => { setFormOpen(false); setEditing(null) }}>
          <section className="recommendation-modal facility-modal card" role="dialog" aria-modal="true" aria-labelledby="facility-form-heading" onClick={event => event.stopPropagation()}>
            <button className="modal-close" type="button" onClick={() => { setFormOpen(false); setEditing(null) }} aria-label="Close facility form"><X size={18} /></button>
            <div className="eyebrow">NETWORK ADMINISTRATION</div>
            <h2 id="facility-form-heading">{editing ? 'Edit healthcare facility' : 'Add healthcare facility'}</h2>
            <FacilityForm draft={draft} setDraft={setDraft} saving={saving} onSubmit={save} error={actionError} />
          </section>
        </div>
      )}
    </div>
  )
}

function FacilityForm({ draft, setDraft, saving, onSubmit, error }: {
  draft: FacilityDraft
  setDraft: React.Dispatch<React.SetStateAction<FacilityDraft>>
  saving: boolean
  onSubmit: (event: React.FormEvent<HTMLFormElement>) => void
  error: string
}) {
  const update = (key: keyof FacilityDraft, value: string) => setDraft(current => ({ ...current, [key]: value }))
  const states = useData<{ id: string; code: string; name: string }>('intelligence/locations/states')
  const districts = useOptionalData<{ id: string; code: string; name: string; stateId: string }>(
    draft.stateId ? `intelligence/locations/districts?stateId=${encodeURIComponent(draft.stateId)}` : null,
  )
  return (
    <form className="inventory-form" onSubmit={onSubmit}>
      <label>Facility name<input value={draft.facilityName} onChange={event => update('facilityName', event.target.value)} minLength={2} maxLength={160} required /></label>
      <div className="inventory-form-row">
        <label>Facility type<input value={draft.facilityType} onChange={event => update('facilityType', event.target.value)} maxLength={80} required /></label>
        <label>City / town<input value={draft.city} onChange={event => update('city', event.target.value)} maxLength={100} required /></label>
      </div>
      <label>Street address<input value={draft.address} onChange={event => update('address', event.target.value)} maxLength={240} /></label>
      <div className="inventory-form-row">
        <label>State / Union Territory<select value={draft.stateId} onChange={event => setDraft(current => ({ ...current, stateId: event.target.value, districtId: '' }))} required>
          <option value="">{states.loading ? 'Loading states...' : 'Select state / UT'}</option>
          {states.data.map(state => <option key={state.id} value={state.id}>{state.name}</option>)}
        </select></label>
        <label>District (optional)<select value={draft.districtId} onChange={event => update('districtId', event.target.value)} disabled={!draft.stateId || districts.loading || !districts.data.length}>
          <option value="">{districts.loading ? 'Loading districts...' : draft.stateId && !districts.data.length ? 'No districts loaded' : 'Select district'}</option>
          {districts.data.map(district => <option key={district.id} value={district.id}>{district.name}</option>)}
        </select></label>
      </div>
      <div className="inventory-form-row">
        <label>PIN / postal code<input value={draft.postalCode} onChange={event => update('postalCode', event.target.value)} maxLength={20} /></label>
        <span className="form-hint">Country: India</span>
      </div>
      <div className="inventory-form-row">
        <label>Latitude<input type="number" min="-90" max="90" step="any" value={draft.latitude} onChange={event => update('latitude', event.target.value)} /></label>
        <label>Longitude<input type="number" min="-180" max="180" step="any" value={draft.longitude} onChange={event => update('longitude', event.target.value)} /></label>
      </div>
      <small>Coordinates are optional, but both are required for a map marker. Verify them against the facility location.</small>
      <div className="inventory-form-row">
        <label>Contact phone<input value={draft.phone} onChange={event => update('phone', event.target.value)} maxLength={40} /></label>
        <label>Contact email<input type="email" value={draft.email} onChange={event => update('email', event.target.value)} maxLength={254} /></label>
      </div>
      <label>Status<select value={draft.status} onChange={event => update('status', event.target.value as FacilityDraft['status'])}><option value="active">Active</option><option value="inactive">Inactive</option><option value="maintenance">Maintenance</option></select></label>
      {(states.error || districts.error) && <div className="form-error" role="alert">{states.error || districts.error}</div>}
      {error && <div className="form-error" role="alert">{error}</div>}
      <button className="primary full" type="submit" disabled={saving}>{saving ? 'Saving facility...' : 'Save facility'}</button>
    </form>
  )
}

type UserDraft = {
  fullName: string; email: string; role: 'admin' | 'facilityManager'
  facilityId: string; active: boolean; password: string
}

function UsersPage() {
  const [query, setQuery] = useState('')
  const [role, setRole] = useState('all')
  const [facilityId, setFacilityId] = useState('all')
  const params = new URLSearchParams()
  if (query.trim()) params.set('q', query.trim())
  if (role !== 'all') params.set('role', role)
  if (facilityId !== 'all') params.set('facilityId', facilityId)
  const users = useData<ManagedUser>(`users?${params.toString()}`)
  const facilities = useData<Facility>('facilities')
  const identity = useResource<CurrentUser>('auth/me')
  const [editing, setEditing] = useState<ManagedUser | null>(null)
  const [formOpen, setFormOpen] = useState(false)
  const [saving, setSaving] = useState(false)
  const [actionError, setActionError] = useState('')
  const [draft, setDraft] = useState<UserDraft>({
    fullName: '', email: '', role: 'facilityManager', facilityId: '', active: true, password: '',
  })

  const openForm = (user?: ManagedUser) => {
    setEditing(user || null)
    setDraft({
      fullName: user?.fullName || '',
      email: user?.email || '',
      role: user?.role || 'facilityManager',
      facilityId: user?.facilityId || '',
      active: user?.active ?? true,
      password: '',
    })
    setActionError('')
    setFormOpen(true)
  }

  const save = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setSaving(true)
    setActionError('')
    const body = {
      fullName: draft.fullName,
      email: draft.email,
      role: draft.role,
      facilityId: draft.role === 'facilityManager' ? draft.facilityId : null,
      active: draft.active,
      ...(!editing ? { password: draft.password } : {}),
    }
    try {
      await apiRequest(editing ? `users/${editing.id}` : 'users', {
        method: editing ? 'PUT' : 'POST',
        body: JSON.stringify(body),
      })
      setFormOpen(false)
      setEditing(null)
      users.reload()
    } catch (requestError) {
      setActionError(requestError instanceof Error ? requestError.message : 'User could not be saved')
    } finally {
      setSaving(false)
    }
  }

  const toggleActive = async (user: ManagedUser) => {
    const nextActive = !user.active
    const action = nextActive ? 'activate' : 'deactivate'
    if (!window.confirm(`Are you sure you want to ${action} ${user.fullName}? Their existing sessions will be revoked.`)) return
    setActionError('')
    try {
      await apiRequest(`users/${user.id}`, {
        method: 'PUT',
        body: JSON.stringify({
          fullName: user.fullName,
          email: user.email,
          role: user.role,
          facilityId: user.facilityId,
          active: nextActive,
        }),
      })
      users.reload()
    } catch (requestError) {
      setActionError(requestError instanceof Error ? requestError.message : `User could not be ${action}d`)
    }
  }

  if (users.loading || facilities.loading || identity.loading) return <Loading text="Loading user directory..." />
  if (users.error) return <DataError message={users.error} retry={users.reload} />
  if (facilities.error) return <DataError message={facilities.error} retry={facilities.reload} />
  const activeFacilities = facilities.data.filter(facility => facility.status === 'active')
  return (
    <div className="page-enter">
      <PageHeader
        title="User Management"
        description="Create accounts, assign facility access and manage authorised roles."
        action={<button className="primary" onClick={() => openForm()}><UserPlus size={16} /> Add user</button>}
      />
      {actionError && <div className="form-error action-error" role="alert">{actionError}</div>}
      <section className="card user-admin-note"><ShieldCheck size={18} /><p>Role and facility changes take effect immediately and revoke existing sessions. Public registration cannot create administrator accounts.</p></section>
      <div className="toolbar user-toolbar">
        <div className="table-search"><Search size={16} /><input value={query} onChange={event => setQuery(event.target.value)} placeholder="Search name or email..." /></div>
        <select value={role} onChange={event => setRole(event.target.value)} aria-label="Filter by role">
          <option value="all">All roles</option><option value="admin">Administrators</option><option value="facilityManager">Facility managers</option>
        </select>
        <select value={facilityId} onChange={event => setFacilityId(event.target.value)} aria-label="Filter by facility">
          <option value="all">All facilities</option>{facilities.data.map(facility => <option key={facility.id} value={facility.id}>{facility.name}</option>)}
        </select>
      </div>
      <section className="card table-card">
        <div className="table-wrap"><table><thead><tr><th>User</th><th>Role</th><th>Assigned facility</th><th>Status</th><th>Created</th><th>Actions</th></tr></thead>
          <tbody>{users.data.map(user => (
            <tr key={user.id}>
              <td><div className="medicine-cell"><span className="medicine-icon"><CircleUserRound size={15} /></span><div><strong>{user.fullName}</strong><small>{user.email}</small></div></div></td>
              <td>{user.role === 'admin' ? 'Administrator' : 'Facility manager'}</td>
              <td>{user.facilityName || 'Network-wide'}</td>
              <td><StatusBadge status={user.active ? 'Active' : 'Inactive'} /></td>
              <td>{new Date(user.createdAt).toLocaleDateString()}</td>
              <td><div className="table-actions">
                <button className="secondary compact-action" onClick={() => openForm(user)} aria-label={`Edit ${user.fullName}`}><Pencil size={14} /> Edit</button>
                <button className="secondary compact-action" onClick={() => toggleActive(user)} disabled={user.id === identity.data?.id} aria-label={`${user.active ? 'Deactivate' : 'Activate'} ${user.fullName}`}>{user.active ? 'Deactivate' : 'Activate'}</button>
              </div></td>
            </tr>
          ))}</tbody>
        </table>{!users.data.length && <EmptyState message="No users match these search and role filters." />}</div>
        <div className="table-footer"><span>{users.data.length} user account{users.data.length === 1 ? '' : 's'} shown</span><button className="secondary compact-action" onClick={users.reload}>Refresh</button></div>
      </section>
      {formOpen && (
        <div className="modal-backdrop" role="presentation" onClick={() => setFormOpen(false)}>
          <section className="recommendation-modal user-modal card" role="dialog" aria-modal="true" aria-labelledby="user-form-heading" onClick={event => event.stopPropagation()}>
            <button className="modal-close" type="button" onClick={() => setFormOpen(false)} aria-label="Close user form"><X size={18} /></button>
            <div className="eyebrow">ADMINISTRATOR ACCESS</div>
            <h2 id="user-form-heading">{editing ? 'Edit user account' : 'Create user account'}</h2>
            <form className="inventory-form" onSubmit={save}>
              <label>Full name<input value={draft.fullName} onChange={event => setDraft(value => ({ ...value, fullName: event.target.value }))} minLength={2} maxLength={120} required /></label>
              <label>Email address<input type="email" value={draft.email} onChange={event => setDraft(value => ({ ...value, email: event.target.value }))} maxLength={254} required /></label>
              <label>Authorised role<select value={draft.role} disabled={editing?.id === identity.data?.id} onChange={event => setDraft(value => ({ ...value, role: event.target.value as UserDraft['role'], facilityId: event.target.value === 'admin' ? '' : value.facilityId }))}><option value="facilityManager">Facility manager</option><option value="admin">Administrator</option></select></label>
              {draft.role === 'facilityManager' && <label>Assigned healthcare facility<select value={draft.facilityId} onChange={event => setDraft(value => ({ ...value, facilityId: event.target.value }))} required><option value="">Select active facility</option>{activeFacilities.map(facility => <option key={facility.id} value={facility.id}>{facility.name}</option>)}</select></label>}
              {!editing && <label>Temporary password<input type="password" autoComplete="new-password" value={draft.password} onChange={event => setDraft(value => ({ ...value, password: event.target.value }))} minLength={12} required /><small>At least 12 characters. Share through an approved secure channel.</small></label>}
              <label className="user-active-check"><input type="checkbox" checked={draft.active} disabled={editing?.id === identity.data?.id} onChange={event => setDraft(value => ({ ...value, active: event.target.checked }))} /> Account active</label>
              {actionError && <div className="form-error" role="alert">{actionError}</div>}
              <button className="primary full" type="submit" disabled={saving}>{saving ? 'Saving account...' : 'Save user'}</button>
            </form>
          </section>
        </div>
      )}
    </div>
  )
}

function ProfilePage() {
  const navigate = useNavigate()
  const profile = useResource<UserProfile>('profile')
  const [profileDraft, setProfileDraft] = useState<{ fullName: string; email: string } | null>(null)
  const [saving, setSaving] = useState(false)
  const [profileError, setProfileError] = useState('')
  const [profileMessage, setProfileMessage] = useState('')
  const [currentPassword, setCurrentPassword] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [passwordSaving, setPasswordSaving] = useState(false)
  const [passwordError, setPasswordError] = useState('')
  const [passwordMessage, setPasswordMessage] = useState('')

  const fullName = profileDraft?.fullName ?? profile.data?.fullName ?? ''
  const email = profileDraft?.email ?? profile.data?.email ?? ''

  const saveProfile = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setSaving(true)
    setProfileError('')
    setProfileMessage('')
    try {
      await apiRequest('profile', { method: 'PUT', body: JSON.stringify({ fullName, email }) })
      setProfileMessage('Profile details saved.')
      setProfileDraft(null)
      profile.reload()
    } catch (requestError) {
      setProfileError(requestError instanceof Error ? requestError.message : 'Profile could not be updated')
    } finally {
      setSaving(false)
    }
  }

  const changePassword = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setPasswordError('')
    setPasswordMessage('')
    if (newPassword !== confirmPassword) {
      setPasswordError('New passwords do not match.')
      return
    }
    setPasswordSaving(true)
    try {
      await apiRequest('profile/password', {
        method: 'POST',
        body: JSON.stringify({ currentPassword, newPassword }),
      })
      setPasswordMessage('Password updated. Your other sessions have been revoked; sign in again with your new password.')
      window.setTimeout(() => {
        localStorage.removeItem('mediguard-token')
        localStorage.removeItem('mediguard-role')
        sessionStorage.removeItem('mediguard-token')
        sessionStorage.removeItem('mediguard-role')
        navigate('/login', { replace: true })
      }, 1200)
    } catch (requestError) {
      setPasswordError(requestError instanceof Error ? requestError.message : 'Password could not be changed')
    } finally {
      setPasswordSaving(false)
    }
  }

  if (profile.loading) return <Loading text="Loading your account..." />
  if (profile.error || !profile.data) return <DataError message={profile.error || 'Profile is unavailable'} retry={profile.reload} />
  return (
    <div className="page-enter">
      <PageHeader title="My Profile" description="Review your account and assigned access. Sensitive changes require verification." />
      <section className="card profile-summary">
        <span className="avatar"><CircleUserRound size={22} /></span>
        <div><h2>{profile.data.fullName}</h2><p>{profile.data.role === 'admin' ? 'Network administrator' : 'Facility manager'} · {profile.data.facilityName || 'Network-wide access'}</p></div>
        <StatusBadge status={profile.data.active ? 'Active' : 'Inactive'} />
      </section>
      <div className="profile-grid">
        <section className="card settings-card">
          <h2>Account information</h2>
          <form className="inventory-form" onSubmit={saveProfile}>
            <label>Full name<input autoComplete="name" value={fullName} onChange={event => setProfileDraft(value => ({ fullName: event.target.value, email: value?.email ?? profile.data?.email ?? '' }))} minLength={2} maxLength={120} required /></label>
            <label>Email address<input type="email" autoComplete="email" value={email} onChange={event => setProfileDraft(value => ({ fullName: value?.fullName ?? profile.data?.fullName ?? '', email: event.target.value }))} maxLength={254} required /></label>
            <label>Role<input value={profile.data.role === 'admin' ? 'Administrator' : 'Facility manager'} readOnly /></label>
            <label>Assigned facility<input value={profile.data.facilityName || 'Network-wide'} readOnly /></label>
            {profileError && <div className="form-error" role="alert">{profileError}</div>}
            {profileMessage && <div className="form-success" role="status">{profileMessage}</div>}
            <button className="primary" type="submit" disabled={saving}>{saving ? 'Saving...' : 'Save profile'}</button>
          </form>
          <p className="profile-meta">Account created {new Date(profile.data.createdAt).toLocaleDateString()}.</p>
        </section>
        <section className="card settings-card">
          <h2><KeyRound size={18} /> Change password</h2>
          <form className="inventory-form" onSubmit={changePassword}>
            <label>Current password<input type="password" autoComplete="current-password" value={currentPassword} onChange={event => setCurrentPassword(event.target.value)} required /></label>
            <label>New password<input type="password" autoComplete="new-password" value={newPassword} onChange={event => setNewPassword(event.target.value)} minLength={12} required /></label>
            <label>Confirm new password<input type="password" autoComplete="new-password" value={confirmPassword} onChange={event => setConfirmPassword(event.target.value)} minLength={12} required /></label>
            {passwordError && <div className="form-error" role="alert">{passwordError}</div>}
            {passwordMessage && <div className="form-success" role="status">{passwordMessage}</div>}
            <button className="primary" type="submit" disabled={passwordSaving}>{passwordSaving ? 'Updating password...' : 'Update password'}</button>
          </form>
          <p className="profile-meta">Changing your password revokes all active sessions, including this one.</p>
        </section>
      </div>
    </div>
  )
}

function Overview() {
  const navigate = useNavigate()
  const inventory = useData<InventoryRow>('inventory')
  const predictions = useData<Prediction>('predictions')
  const expiry = useData<Expiry>('expiry')
  const proposals = useData<Proposal>('redistribution')
  const facilities = useData<Facility>('facilities')
  const trends = useData<InventoryTrend>('dashboard/inventory-trends')
  const [recommendationOpen, setRecommendationOpen] = useState(false)
  const ifLoading = inventory.loading || predictions.loading || expiry.loading || proposals.loading || facilities.loading || trends.loading
  const critical = predictions.data.filter(p => p.risk === 'Critical' || p.risk === 'High').length
  const nearExpiryRows = expiry.data.filter(e => e.days_remaining >= 0 && e.days_remaining <= 90)
  const nearExpiry = nearExpiryRows.length
  const proposedRows = proposals.data.filter(p => p.status === 'Proposed')
  const proposed = proposedRows.length
  const proposal = proposals.data.find(row => row.status === 'Proposed')
  const shortage = proposal && predictions.data.find(row => row.medicine === proposal.medicine && row.facility === proposal.destination)
  const source = proposal && inventory.data.find(row => row.medicine === proposal.medicine && row.facility === proposal.source)
  const recommendation = proposal && shortage && source ? { proposal, shortage, source, quantity: proposal.quantity } : null
  const inventoryHealth = [
    { name: 'Healthy', value: inventory.data.filter(i => i.status === 'Low').length, color: '#25a989' },
    { name: 'Elevated', value: inventory.data.filter(i => i.status === 'Medium' || i.status === 'High').length, color: '#ed9b48' },
    { name: 'Critical', value: inventory.data.filter(i => i.status === 'Critical').length, color: '#dc6971' },
    { name: 'Unknown', value: inventory.data.filter(i => i.status === 'Unknown').length, color: '#71809a' },
  ]
  const chartData = trends.data.map(point => ({
    day: new Date(`${point.date}T00:00:00`).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }),
    actual: point.actual,
    forecast: point.forecast,
  }))
  const facilityData = facilities.data.map(facility => ({
    facility: facility.name.replace(' Hospital', '').replace(' Medical Centre', '').replace(' Community Health', ''),
    available: inventory.data.filter(row => row.facility === facility.name).reduce((sum, row) => sum + row.quantity, 0),
  }))
  if (ifLoading) return <Loading />
  const loadError = inventory.error || predictions.error || expiry.error || proposals.error || facilities.error || trends.error
  if (loadError) return <DataError message={loadError} retry={() => { inventory.reload(); predictions.reload(); expiry.reload(); proposals.reload(); facilities.reload(); trends.reload() }} />
  return (
    <div className="page-enter page-enter-raised">
      <section className="dashboard-hero">
        <img src="/assets/healthcare-pharmacy-team.jpg" alt="Healthcare professionals coordinating care" onError={imageFallback} />
        <div className="dashboard-hero-shade" />
        <div className="dashboard-hero-copy">
          <div className="dashboard-hero-status"><span /> SYSTEM OPERATIONAL</div>
          <div className="dashboard-hero-kicker">AUSHADYN · SMARTER SUPPLY. SAFER CARE.</div>
          <h1>Smarter Medicine Supply Starts Here.</h1>
          <p>AI-Powered Medicine Supply Intelligence Platform.</p>
          <div className="dashboard-hero-actions"><NavLink to="/inventory">Explore Inventory <ArrowRight size={15} /></NavLink><NavLink to="/predictions">View AI Predictions <TrendingUp size={15} /></NavLink></div>
        </div>
        <div className="dashboard-hero-facts"><div><strong>{facilities.data.length}</strong><small>connected facilities</small></div><div><strong>{new Set(inventory.data.map(row => row.medicine_id)).size}</strong><small>medicines monitored</small></div></div>
      </section>
      <div className="kpi-grid medi-kpis">
        <Kpi icon={<ShieldCheck />} label="Total Healthcare Facilities" value={String(facilities.data.length)} detail="Across the care network" trend="All facilities connected" tone="blue" />
        <Kpi icon={<Boxes />} label="Medicines Monitored" value={String(new Set(inventory.data.map(i => i.medicine)).size)} detail={`${inventory.data.length} facility stock records`} trend="Inventory synced" tone="violet" />
        <Kpi icon={<AlertTriangle />} label="Predicted Stockout Risks" value={String(critical)} detail="Need prompt review" trend="Calculated from stock + demand" tone="red" />
        <Kpi icon={<CalendarClock />} label="Expiring Medicines" value={String(nearExpiry)} detail="Batch expiry within 90 days" trend="Review before expiry" tone="amber" />
        <Kpi icon={<Truck />} label="Suggested Transfers" value={String(proposed)} detail="Pending human review" trend="No transfers execute automatically" tone="green" />
      </div>
      <section className="intelligence-banner">
        <div className="banner-icon"><TrendingUp /></div>
        <div><div className="eyebrow">SUPPLY NETWORK BRIEF</div><strong>{critical} high or critical stockout {critical === 1 ? 'risk' : 'risks'} detected across the network.</strong><p>{proposed} redistribution {proposed === 1 ? 'recommendation is' : 'recommendations are'} available for human review.</p></div>
        <NavLink to="/predictions">Review risks <ArrowRight size={16} /></NavLink>
      </section>
      <div className="dashboard-grid medi-dashboard">
        <section className="card chart-card">
          <CardHead title="Medicine demand prediction" subtitle="Daily network demand · units" action={<span className="chart-period">Last 7 days</span>} />
          <div className="chart-legend"><span className="legend-actual" /> Consumption <span className="legend-forecast" /> Forecast</div>
          <Suspense fallback={<div className="chart-loading" style={{ height: 225 }}>Loading chart...</div>}>
            <DashboardDemandChart data={chartData} />
          </Suspense>
        </section>
        <section className="card health-card">
          <CardHead title="Inventory availability" subtitle="Status across facility stock records" />
          <div className="donut-wrap">
            <Suspense fallback={<div className="chart-loading" style={{ height: 190 }}>Loading chart...</div>}>
              <InventoryHealthChart data={inventoryHealth} />
            </Suspense>
            <div className="donut-center"><strong>{inventory.data.length}</strong><small>stock records</small></div>
          </div>
          <div className="legend">{inventoryHealth.map(v => <div key={v.name}><span style={{ background: v.color }} /><small>{v.name}</small><strong>{v.value}</strong></div>)}</div>
        </section>
        <section className="card facility-chart-card">
          <CardHead title="Facility inventory comparison" subtitle="Available units by facility" />
          <Suspense fallback={<div className="chart-loading" style={{ height: 210 }}>Loading chart...</div>}>
            <FacilityInventoryChart data={facilityData} />
          </Suspense>
        </section>
        <section className="card alerts-card">
          <CardHead title="Supply alerts" subtitle="Prioritised for your review" action={<NavLink className="text-button" to="/predictions">View all</NavLink>} />
          <div className="alert-list">
            {predictions.data.filter(p => p.risk === 'Critical' || p.risk === 'High').slice(0, 3).map(p => (
              <div className="alert-row" key={p.id}><span className="alert-dot" /><div><strong>{p.medicine}</strong><small>{p.facility}</small></div><div className="alert-meta"><strong>{p.days ? `${Math.floor(p.days)} days` : '—'}</strong><small>until stockout</small></div></div>
            ))}
            {nearExpiryRows.slice(0, 1).map(row => (
              <div className="alert-row expiry-alert" key={`expiry-${row.id}`}><span className="alert-dot orange" /><div><strong>{row.medicine}</strong><small>{row.facility} · batch {row.batch}</small></div><div className="alert-meta"><strong>{row.days_remaining} days</strong><small>to expiry</small></div></div>
            ))}
          </div>
        </section>
      </div>
      <section className="redistribution-feature card">
        <div className="recommendation-title"><div className="recommendation-icon"><RouteIcon size={18} /></div><div><span className="eyebrow">SMART REDISTRIBUTION</span><h2>Move the right stock where it’s needed</h2></div><span className="ai-tag"><TrendingUp size={13} /> Rule-based recommendation</span></div>
        {recommendation ? (
          <>
            <div className="rescue-grid">
              <div className="rescue-facility shortage"><small>SHORTAGE FACILITY</small><strong>{recommendation.shortage.facility}</strong><span><AlertTriangle size={14} /> {recommendation.shortage.quantity} {recommendation.shortage.medicine} units on hand</span><em>Projected stockout {recommendation.shortage.days !== null ? `in ${Math.floor(recommendation.shortage.days)} days` : 'not estimated'}</em></div>
              <div className="rescue-transfer"><span>{recommendation.quantity} units suggested</span><div><i /><ArrowRight size={18} /><i /></div><small>{recommendation.shortage.medicine}</small></div>
              <div className="rescue-facility surplus"><small>SURPLUS FACILITY</small><strong>{recommendation.source.facility}</strong><span><ShieldCheck size={14} /> {recommendation.source.quantity} unexpired units</span><em>Suggested quantity: {recommendation.quantity} units</em></div>
            </div>
            <div className="recommendation-bottom"><p><ShieldCheck size={15} /> Suggestion uses same-medicine stock and preserves the source facility’s safety stock. It is advisory and requires human review.</p><button className="primary" onClick={() => setRecommendationOpen(true)}>View Recommendation <ArrowRight size={15} /></button></div>
          </>
        ) : (
          <div className="no-recommendation"><ShieldCheck size={17} /> No currently feasible shortage-to-surplus match. Keep monitoring network inventory.</div>
        )}
      </section>
      {recommendationOpen && recommendation && (
        <div className="modal-backdrop" role="presentation" onClick={() => setRecommendationOpen(false)}>
          <section className="recommendation-modal card" role="dialog" aria-modal="true" aria-labelledby="recommendation-heading" onClick={e => e.stopPropagation()}>
            <button className="modal-close" onClick={() => setRecommendationOpen(false)} aria-label="Close recommendation"><X size={18} /></button>
            <div className="recommendation-icon"><RouteIcon size={18} /></div>
            <span className="eyebrow">EXPLAINABLE SUPPLY SUGGESTION</span>
            <h2 id="recommendation-heading">{recommendation.shortage.medicine} · {recommendation.quantity} units</h2>
            <p>Potential movement from <strong>{recommendation.source.facility}</strong> to <strong>{recommendation.shortage.facility}</strong>.</p>
            <div className="modal-facts"><div><small>Destination stock</small><strong>{recommendation.shortage.quantity} units</strong></div><div><small>Proposal batch · expiry</small><strong>{recommendation.proposal.batch} · {recommendation.proposal.expiry_date}</strong></div></div>
            <p>{recommendation.proposal.explanation}</p>
            <p className="modal-disclaimer">This is an advisory proposal generated from recorded demand, batch expiry and safety-stock constraints. It is not a transfer authorization; review local requirements before action.</p>
            <button className="primary full" onClick={() => { setRecommendationOpen(false); navigate('/redistribution') }}>Open redistribution review <ArrowRight size={15} /></button>
          </section>
        </div>
      )}
    </div>
  )
}

function Kpi({ icon, label, value, detail, trend, tone }: { icon: React.ReactNode; label: string; value: string; detail: string; trend: string; tone: string }) {
  return <section className="kpi-card"><div className={`kpi-icon ${tone}`}>{icon}</div><div className="kpi-content"><small>{label}</small><strong>{value}</strong><span>{detail}</span><em>{trend}</em></div></section>
}

function CardHead({ title, subtitle, action }: { title: string; subtitle: string; action?: React.ReactNode }) {
  return <div className="card-head"><div><h2>{title}</h2><p>{subtitle}</p></div>{action}</div>
}

function InventoryBatchModal({ editing, onClose, onSaved }: {
  editing: InventoryBatchRow | null; onClose: () => void; onSaved: () => void
}) {
  const facilities = useData<Facility>('facilities')
  const medicines = useData<MedicineRecord>('medicines')
  const [facilityId, setFacilityId] = useState(editing?.facilityId || '')
  const [medicineId, setMedicineId] = useState(editing?.medicineId || '')
  const [batchNumber, setBatchNumber] = useState(editing?.batchNumber || '')
  const [quantity, setQuantity] = useState(editing ? String(editing.quantityAvailable) : '')
  const [expiryDate, setExpiryDate] = useState(editing?.expiryDate || '')
  const [storageConditions, setStorageConditions] = useState(editing?.storageConditions || 'Store according to product label')
  const [supplier, setSupplier] = useState(editing?.supplier || '')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const selectedMedicine = medicines.data.find(medicine => medicine.id === medicineId)

  const submit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!selectedMedicine) return
    setSaving(true)
    setError('')
    try {
      const body = editing
        ? {
          batchNumber,
          quantityAvailable: Number(quantity),
          expiryDate,
          storageConditions,
          supplier,
        }
        : {
          facilityId,
          medicineId,
          batchNumber,
          quantityAvailable: Number(quantity),
          expiryDate,
          storageConditions,
          supplier,
          safetyStockLevel: selectedMedicine?.safetyStockLevel,
          supplierLeadTime: selectedMedicine?.supplierLeadTime,
        }
      await apiRequest(editing ? `inventory/${editing.id}` : 'inventory', {
        method: editing ? 'PUT' : 'POST',
        body: JSON.stringify(body),
      })
      onSaved()
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'Inventory batch could not be saved')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="modal-backdrop" role="presentation" onClick={onClose}>
      <section className="recommendation-modal inventory-modal card" role="dialog" aria-modal="true" aria-labelledby="inventory-form-heading" onClick={event => event.stopPropagation()}>
        <button className="modal-close" onClick={onClose} aria-label="Close inventory form"><X size={18} /></button>
        <div className="eyebrow">BATCH-LEVEL STOCK RECORD</div>
        <h2 id="inventory-form-heading">{editing ? 'Edit inventory batch' : 'Add inventory batch'}</h2>
        {facilities.loading || medicines.loading ? <Loading text="Loading facilities and medicines..." /> : (
          <form className="inventory-form" onSubmit={submit}>
            {facilities.error && <div className="form-error" role="alert">{facilities.error}</div>}
            {medicines.error && <div className="form-error" role="alert">{medicines.error}</div>}
            {!editing && (!facilities.data.length || !medicines.data.length)
              ? <EmptyState message="Create a facility and medicine before adding a stock batch." />
              : <>
                {!editing && <label>Healthcare facility<select value={facilityId} onChange={event => setFacilityId(event.target.value)} required><option value="">Select facility</option>{facilities.data.map(facility => <option key={facility.id} value={facility.id}>{facility.name}</option>)}</select></label>}
                {!editing && <label>Medicine<select value={medicineId} onChange={event => setMedicineId(event.target.value)} required><option value="">Select medicine</option>{medicines.data.map(medicine => <option key={medicine.id} value={medicine.id}>{medicine.name}</option>)}</select></label>}
                {editing && <div className="batch-identity"><strong>{editing.medicine}</strong><span>{editing.facility} · {editing.batchNumber}</span></div>}
                <div className="inventory-form-row">
                  <label>Batch number<input value={batchNumber} onChange={event => setBatchNumber(event.target.value)} maxLength={100} required /></label>
                  <label>Quantity<input type="number" min="0" max="100000000" step="1" value={quantity} onChange={event => setQuantity(event.target.value)} required /></label>
                </div>
                <label>Expiry date<input type="date" value={expiryDate} onChange={event => setExpiryDate(event.target.value)} required /></label>
                <label>Storage conditions<input value={storageConditions} onChange={event => setStorageConditions(event.target.value)} maxLength={240} /></label>
                <label>Supplier<input value={supplier} onChange={event => setSupplier(event.target.value)} maxLength={120} /></label>
                {error && <div className="form-error" role="alert">{error}</div>}
                <button className="primary full" type="submit" disabled={saving || (!editing && !selectedMedicine)}>{saving ? 'Saving batch...' : editing ? 'Save batch changes' : 'Save inventory batch'}</button>
              </>}
          </form>
        )}
      </section>
    </div>
  )
}

function InventoryAuditModal({ inventoryId, onClose }: { inventoryId: string; onClose: () => void }) {
  const audit = useData<AuditRow>(`inventory/${inventoryId}/audit`)
  return (
    <div className="modal-backdrop" role="presentation" onClick={onClose}>
      <section className="recommendation-modal audit-modal card" role="dialog" aria-modal="true" aria-labelledby="inventory-audit-heading" onClick={event => event.stopPropagation()}>
        <button className="modal-close" onClick={onClose} aria-label="Close audit history"><X size={18} /></button>
        <div className="eyebrow">INVENTORY AUDIT TRAIL</div><h2 id="inventory-audit-heading">Batch change history</h2>
        {audit.loading ? <Loading text="Loading audit history..." /> : audit.error ? <DataError message={audit.error} retry={audit.reload} /> : (
          <div className="audit-list">{audit.data.map(row => (
            <article className="audit-entry" key={row.id}><div><StatusBadge status={row.action} /><strong>{row.actor}</strong><time>{new Date(row.occurredAt).toLocaleString()}</time></div>
              <p>{row.changedFields.length ? `Changed: ${row.changedFields.join(', ')}` : row.action}</p>
              {row.notes && <small>{row.notes}</small>}
              <details><summary>Before / after values</summary><pre>{JSON.stringify({ before: row.before, after: row.after }, null, 2)}</pre></details>
            </article>
          ))}{!audit.data.length && <EmptyState message="No recorded changes exist for this batch." />}</div>
        )}
      </section>
    </div>
  )
}

function InventoryAuditHistory() {
  const audit = useData<AuditRow & { facility?: string; medicine?: string }>('inventory/audit')
  if (audit.loading) return <Loading text="Loading inventory audit history..." />
  if (audit.error) return <DataError message={audit.error} retry={audit.reload} />
  return (
    <section className="card table-card audit-history">
      <div className="card-head"><div><h2>Inventory change history</h2><p>Recorded batch creation, updates, deletion and transfer stock movements.</p></div><button className="secondary compact-action" onClick={audit.reload}>Refresh</button></div>
      <div className="table-wrap"><table><thead><tr><th>When</th><th>Medicine</th><th>Facility</th><th>Action</th><th>Changed by</th><th>Quantity</th><th>Details</th></tr></thead><tbody>
        {audit.data.map(row => <tr key={row.id}><td>{new Date(row.occurredAt).toLocaleString()}</td><td>{row.medicine || '—'}</td><td>{row.facility || '—'}</td><td><StatusBadge status={row.action} /></td><td>{row.actor}</td><td>{String(row.before?.quantityAvailable ?? '—')} → {String(row.after?.quantityAvailable ?? '—')}</td><td>{row.notes || row.changedFields.join(', ')}</td></tr>)}
      </tbody></table>{!audit.data.length && <EmptyState message="No inventory changes have been recorded yet." />}</div>
    </section>
  )
}

function MedicineAuditModal({ medicineId, onClose }: { medicineId: string; onClose: () => void }) {
  const audit = useData<AuditRow>(`medicines/${medicineId}/audit`)
  return (
    <div className="modal-backdrop" role="presentation" onClick={onClose}>
      <section className="recommendation-modal audit-modal card" role="dialog" aria-modal="true" aria-labelledby="medicine-audit-heading" onClick={event => event.stopPropagation()}>
        <button className="modal-close" onClick={onClose} aria-label="Close medicine history"><X size={18} /></button>
        <div className="eyebrow">CATALOGUE AUDIT TRAIL</div><h2 id="medicine-audit-heading">Medicine change history</h2>
        {audit.loading ? <Loading text="Loading catalogue history..." /> : audit.error ? <DataError message={audit.error} retry={audit.reload} /> : (
          <div className="audit-list">{audit.data.map(row => <article className="audit-entry" key={row.id}><div><StatusBadge status={row.action} /><strong>{row.actor}</strong><time>{new Date(row.occurredAt).toLocaleString()}</time></div><p>{row.changedFields.length ? `Changed: ${row.changedFields.join(', ')}` : row.action}</p><details><summary>Before / after values</summary><pre>{JSON.stringify({ before: row.before, after: row.after }, null, 2)}</pre></details></article>)}{!audit.data.length && <EmptyState message="No catalogue changes have been recorded." />}</div>
        )}
      </section>
    </div>
  )
}

function MedicineCatalog({ canManage }: { canManage: boolean }) {
  const medicines = useData<MedicineRecord>('medicines')
  const [editing, setEditing] = useState<MedicineRecord | null>(null)
  const [formOpen, setFormOpen] = useState(false)
  const [auditId, setAuditId] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [actionError, setActionError] = useState('')
  const [draft, setDraft] = useState({
    medicineName: '', genericName: '', category: '', unit: 'units', manufacturer: '',
    minimumStockLevel: 0, safetyStockLevel: 0, supplierLeadTime: 7,
  })

  const openForm = (medicine?: MedicineRecord) => {
    setEditing(medicine || null)
    setDraft({
      medicineName: medicine?.name || '',
      genericName: medicine?.genericName || '',
      category: medicine?.category || '',
      unit: medicine?.unit || 'units',
      manufacturer: medicine?.manufacturer || '',
      minimumStockLevel: medicine?.minimumStockLevel || 0,
      safetyStockLevel: medicine?.safetyStockLevel || 0,
      supplierLeadTime: medicine?.supplierLeadTime || 7,
    })
    setActionError('')
    setFormOpen(true)
  }

  const save = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setSaving(true)
    setActionError('')
    try {
      await apiRequest(editing ? `medicines/${editing.id}` : 'medicines', {
        method: editing ? 'PUT' : 'POST',
        body: JSON.stringify(draft),
      })
      setFormOpen(false)
      setEditing(null)
      medicines.reload()
    } catch (requestError) {
      setActionError(requestError instanceof Error ? requestError.message : 'Medicine record could not be saved')
    } finally {
      setSaving(false)
    }
  }

  const remove = async (medicine: MedicineRecord) => {
    if (!window.confirm(`Permanently delete ${medicine.name}? This is only allowed when it has no inventory or operational history.`)) return
    setActionError('')
    try {
      await apiRequest(`medicines/${medicine.id}`, { method: 'DELETE' })
      medicines.reload()
    } catch (requestError) {
      setActionError(requestError instanceof Error ? requestError.message : 'Medicine record could not be deleted')
    }
  }

  if (medicines.loading) return <Loading text="Loading medicine catalogue..." />
  if (medicines.error) return <DataError message={medicines.error} retry={medicines.reload} />
  return (
    <section className="card table-card medicine-catalog">
      <div className="card-head"><div><h2>Medicine catalogue</h2><p>Edit medicine metadata and stock thresholds used by forecasting.</p></div>{canManage && <button className="primary" onClick={() => openForm()}><Boxes size={15} /> Add medicine</button>}</div>
      {actionError && <div className="form-error action-error" role="alert">{actionError}</div>}
      <div className="table-wrap"><table><thead><tr><th>Medicine</th><th>Generic name</th><th>Category</th><th>Unit</th><th>Safety stock</th><th>Lead time</th>{canManage && <th>Actions</th>}</tr></thead><tbody>
        {medicines.data.map(medicine => <tr key={medicine.id}><td><strong>{medicine.name}</strong></td><td>{medicine.genericName}</td><td>{medicine.category}</td><td>{medicine.unit}</td><td>{medicine.safetyStockLevel}</td><td>{medicine.supplierLeadTime} days</td>{canManage && <td><div className="table-actions"><button className="icon-button" onClick={() => setAuditId(medicine.id)} aria-label={`View ${medicine.name} audit history`}><History size={15} /></button><button className="icon-button" onClick={() => openForm(medicine)} aria-label={`Edit ${medicine.name}`}><Pencil size={15} /></button><button className="icon-button danger-action" onClick={() => remove(medicine)} aria-label={`Delete ${medicine.name}`}><Trash2 size={15} /></button></div></td>}</tr>)}
      </tbody></table>{!medicines.data.length && <EmptyState message="No medicine records are configured." />}</div>
      {formOpen && <div className="modal-backdrop" role="presentation" onClick={() => setFormOpen(false)}><section className="recommendation-modal inventory-modal card" role="dialog" aria-modal="true" aria-labelledby="medicine-form-heading" onClick={event => event.stopPropagation()}>
        <button className="modal-close" onClick={() => setFormOpen(false)} aria-label="Close medicine form"><X size={18} /></button><div className="eyebrow">MEDICINE CATALOGUE</div><h2 id="medicine-form-heading">{editing ? 'Edit medicine record' : 'Add medicine'}</h2>
        <form className="inventory-form" onSubmit={save}>
          <label>Medicine name<input value={draft.medicineName} onChange={event => setDraft(value => ({ ...value, medicineName: event.target.value }))} minLength={2} maxLength={160} required /></label>
          <label>Generic name<input value={draft.genericName} onChange={event => setDraft(value => ({ ...value, genericName: event.target.value }))} minLength={2} maxLength={160} required /></label>
          <div className="inventory-form-row"><label>Category<input value={draft.category} onChange={event => setDraft(value => ({ ...value, category: event.target.value }))} minLength={2} maxLength={100} required /></label><label>Unit<input value={draft.unit} onChange={event => setDraft(value => ({ ...value, unit: event.target.value }))} maxLength={40} required /></label></div>
          <label>Manufacturer<input value={draft.manufacturer} onChange={event => setDraft(value => ({ ...value, manufacturer: event.target.value }))} maxLength={120} /></label>
          <div className="inventory-form-row"><label>Minimum stock<input type="number" min="0" value={draft.minimumStockLevel} onChange={event => setDraft(value => ({ ...value, minimumStockLevel: Number(event.target.value) }))} /></label><label>Safety stock<input type="number" min="0" value={draft.safetyStockLevel} onChange={event => setDraft(value => ({ ...value, safetyStockLevel: Number(event.target.value) }))} /></label></div>
          <label>Supplier lead time (days)<input type="number" min="1" max="365" value={draft.supplierLeadTime} onChange={event => setDraft(value => ({ ...value, supplierLeadTime: Number(event.target.value) }))} required /></label>
          {actionError && <div className="form-error" role="alert">{actionError}</div>}
          <button className="primary full" type="submit" disabled={saving}>{saving ? 'Saving medicine...' : 'Save medicine'}</button>
        </form>
      </section></div>}
      {auditId && <MedicineAuditModal medicineId={auditId} onClose={() => setAuditId(null)} />}
    </section>
  )
}

function Inventory() {
  const { data, loading, error, reload } = useData<InventoryBatchRow>('inventory/batches')
  const [search, setSearch] = useState('')
  const [category, setCategory] = useState('All categories')
  const [facility, setFacility] = useState('All facilities')
  const [addOpen, setAddOpen] = useState(false)
  const [editing, setEditing] = useState<InventoryBatchRow | null>(null)
  const [auditId, setAuditId] = useState<string | null>(null)
  const [actionError, setActionError] = useState('')
  const [deleting, setDeleting] = useState<string | null>(null)
  const [page, setPage] = useState(1)
  const filtered = useMemo(() => data.filter(r =>
    r.medicine.toLowerCase().includes(search.toLowerCase()) &&
    (facility === 'All facilities' || r.facilityId === facility) &&
    (category === 'All categories' || r.category === category)), [data, search, category, facility])
  const categories = ['All categories', ...Array.from(new Set(data.map(r => r.category)))]
  const facilities = Array.from(new Map(data.map(row => [row.facilityId, row.facility])).entries())
  const pageSize = 20
  const pageCount = Math.max(1, Math.ceil(filtered.length / pageSize))
  const pageRows = filtered.slice((page - 1) * pageSize, page * pageSize)
  const canManage = ['admin', 'facilityManager'].includes(storedRole() || '')
  const removeBatch = async (batch: InventoryBatchRow) => {
    if (!window.confirm(`Permanently delete batch ${batch.batchNumber} (${batch.quantityAvailable} ${batch.unit}) from ${batch.facility}? This action will remain in the audit history.`)) return
    setDeleting(batch.id)
    setActionError('')
    try {
      await apiRequest(`inventory/${batch.id}`, { method: 'DELETE' })
      reload()
    } catch (requestError) {
      setActionError(requestError instanceof Error ? requestError.message : 'Inventory batch could not be deleted')
    } finally {
      setDeleting(null)
    }
  }
  if (loading) return <Loading />
  if (error) return <DataError message={error} retry={reload} />
  return (
    <div className="page-enter">
      <PageHeader title="Medicine Inventory" description="Manage stock batches, review changes and maintain the medicine catalogue." action={canManage && <button className="primary" onClick={() => { setEditing(null); setAddOpen(true) }}><Boxes size={16} /> Add inventory</button>} />
      {actionError && <div className="form-error action-error" role="alert">{actionError}</div>}
      <PhotoFeature image="/assets/pharmacy-medicine-shelves.jpg" alt="Rows of medicine packages on pharmacy shelves" label="FACILITY INVENTORY" title="Know what is on hand—and where." description="Review medicine availability across facilities before deciding what needs attention." to="/expiry" action="Review expiry signals" />
      <div className="toolbar"><div className="table-search"><Search size={16} /><input value={search} onChange={e => { setSearch(e.target.value); setPage(1) }} placeholder="Search medicines..." /></div><select value={category} onChange={e => { setCategory(e.target.value); setPage(1) }}>{categories.map(c => <option key={c}>{c}</option>)}</select><select className="filter-button" value={facility} onChange={e => { setFacility(e.target.value); setPage(1) }}><option>All facilities</option>{facilities.map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select></div>
      <section className="card table-card"><div className="table-wrap"><table><thead><tr><th>Medicine / batch</th><th>Facility</th><th>Available</th><th>Expiry</th><th>Supplier</th><th>Last updated</th><th>Actions</th></tr></thead><tbody>{pageRows.map(batch => {
        const expired = new Date(`${batch.expiryDate}T23:59:59`) < new Date()
        const stockStatus = expired ? 'Expired' : batch.quantityAvailable < (batch.safetyStockLevel || 0) ? 'Low' : 'Healthy'
        return <tr key={batch.id}>
          <td><div className="medicine-cell"><span className="medicine-icon"><Cross size={14} /></span><div><strong>{batch.medicine}</strong><small>{batch.category} · Batch {batch.batchNumber}</small></div></div></td>
          <td>{batch.facility}</td><td><strong>{batch.quantityAvailable}</strong> {batch.unit}</td><td>{batch.expiryDate}</td><td>{batch.supplier || 'Not specified'}</td><td>{new Date(batch.lastUpdated).toLocaleDateString()}</td>
          <td><div className="table-actions"><StatusBadge status={stockStatus} />{canManage && <><button className="icon-button" onClick={() => setAuditId(batch.id)} aria-label={`View history for ${batch.batchNumber}`}><History size={15} /></button><button className="icon-button" onClick={() => { setEditing(batch); setAddOpen(true) }} aria-label={`Edit ${batch.batchNumber}`}><Pencil size={15} /></button><button className="icon-button danger-action" onClick={() => removeBatch(batch)} disabled={deleting === batch.id} aria-label={`Delete ${batch.batchNumber}`}><Trash2 size={15} /></button></>}</div></td>
        </tr>
      })}</tbody></table>{!filtered.length && <EmptyState message="No inventory batches match these filters." />}</div><div className="table-footer"><span>Showing {filtered.length ? (page - 1) * pageSize + 1 : 0}–{Math.min(page * pageSize, filtered.length)} of {filtered.length} matching batches</span><div className="table-pagination"><button onClick={() => setPage(value => Math.max(1, value - 1))} disabled={page === 1} aria-label="Previous page"><ChevronLeft size={14} /></button><span>Page {page} of {pageCount}</span><button onClick={() => setPage(value => Math.min(pageCount, value + 1))} disabled={page === pageCount} aria-label="Next page"><ChevronRight size={14} /></button></div></div></section>
      <InventoryAuditHistory />
      <MedicineCatalog canManage={storedRole() === 'admin'} />
      {addOpen && <InventoryBatchModal editing={editing} onClose={() => { setAddOpen(false); setEditing(null) }} onSaved={() => { setAddOpen(false); setEditing(null); reload() }} />}
      {auditId && <InventoryAuditModal inventoryId={auditId} onClose={() => setAuditId(null)} />}
    </div>
  )
}

function Predictions() {
  const { data, loading, error, reload } = useData<Prediction>('predictions')
  const trends = useData<InventoryTrend>('dashboard/inventory-trends')
  const [generating, setGenerating] = useState(false)
  const [actionError, setActionError] = useState('')
  const generate = async () => {
    setGenerating(true)
    setActionError('')
    try {
      await apiRequest('predictions/generate', { method: 'POST' })
      reload()
    } catch (requestError) {
      setActionError(requestError instanceof Error ? requestError.message : 'Forecasts could not be generated')
    } finally {
      setGenerating(false)
    }
  }
  if (loading || trends.loading) return <Loading />
  if (error) return <DataError message={error} retry={reload} />
  if (trends.error) return <DataError message={trends.error} retry={trends.reload} />
  return (
    <div className="page-enter">
      <PageHeader title="Stockout Predictions" description="Transparent, deterministic forecasts based on consumption, safety stock and lead time." action={<button className="primary" onClick={generate} disabled={generating}><Activity size={15} /> {generating ? 'Calculating...' : 'Generate forecasts'}</button>} />
      {actionError && <div className="form-error action-error" role="alert">{actionError}</div>}
      <PhotoFeature image="/assets/medical-supply-warehouse.jpg" alt="Shelves of medical supplies in a distribution warehouse" label="PREDICTIVE STOCKOUT INTELLIGENCE" title="Plan with demand and lead time in view." description="Forecasts are calculated from simulated stock, consumption and replenishment assumptions." to="/procurement" action="View procurement plan" />
      <section className="card subpage-chart">
        <CardHead title="Consumption and demand outlook" subtitle="Recorded daily consumption compared with current network demand estimate" />
        <Suspense fallback={<div className="chart-loading" style={{ height: 245 }}>Loading chart...</div>}>
          <PredictionTrendChart data={trends.data} />
        </Suspense>
      </section>
      <div className="prediction-grid">{data.slice(0, 30).map(p => (
        <section className="card prediction-card" key={p.id}>
          <div className="prediction-head"><div className="medicine-icon"><Cross size={15} /></div><div><strong>{p.medicine}</strong><small>{p.facility}</small></div><StatusBadge status={p.risk} /></div>
          <div className="prediction-metrics"><div><small>Available</small><strong>{p.quantity}</strong></div><div><small>Daily use</small><strong>{p.daily_consumption}</strong></div><div><small>Lead time</small><strong>{p.lead_time}d</strong></div></div>
          <div className="risk-track"><span style={{ width: `${Math.min(100, Math.max(8, (p.projected / (Math.max(1, p.safety_stock) * 2)) * 100))}%` }} /></div>
          <div className="prediction-foot"><span><Clock3 size={14} /> {p.days !== null ? `${Math.round(p.days)} days remaining` : 'Insufficient data'}</span><strong>{p.action}</strong></div>
          {p.explanation && <p className="prediction-explanation">{p.explanation}</p>}
        </section>
      ))}{!data.length && <EmptyState message="No stock predictions are available for this account." />}</div>
    </div>
  )
}

function Expiry() {
  const { data, loading, error, reload } = useData<Expiry>('expiry')
  if (loading) return <Loading />
  if (error) return <DataError message={error} retry={reload} />
  return (
    <div className="page-enter">
      <PageHeader title="Expiry Intelligence" description="Identify expiry exposure before inventory becomes unusable." />
      <PhotoFeature image="/assets/pharmacy-medicine-shelves.jpg" alt="Medicine packages organized across pharmacy shelves" label="MEDICINE EXPIRY INTELLIGENCE" title="Give usable stock a better chance to be used." description="See approaching batch dates early and coordinate review within local requirements." to="/inventory" action="Review inventory" />
      <div className="expiry-summary"><div><span className="summary-dot red" /><strong>{data.filter(e => e.days_remaining >= 0 && e.days_remaining <= 7).length}</strong><small>Within 7 days</small></div><div><span className="summary-dot amber" /><strong>{data.filter(e => e.days_remaining >= 0 && e.days_remaining <= 30).length}</strong><small>Within 30 days</small></div><div><span className="summary-dot blue" /><strong>{data.filter(e => e.days_remaining >= 0 && e.days_remaining <= 60).length}</strong><small>Within 60 days</small></div></div>
      <section className="card expiry-timeline"><CardHead title="First-expiring batches" subtitle="Earliest upcoming dates, sorted FEFO-style for review" /><div className="expiry-timeline-list">{data.filter(row => row.days_remaining >= 0).slice(0, 5).map(row => <div className="expiry-timeline-row" key={row.id}><div><strong>{row.medicine}</strong><small>{row.facility} · {row.batch}</small></div><div className="expiry-timeline-track"><span style={{ width: `${Math.min(100, Math.max(8, 100 - row.days_remaining / 90 * 100))}%` }} /></div><StatusBadge status={row.risk} /><small>{row.days_remaining} days</small></div>)}{!data.some(row => row.days_remaining >= 0) && <EmptyState message="No unexpired medicine batches are available to timeline." />}</div></section>
      <section className="card table-card"><div className="table-wrap"><table><thead><tr><th>Medicine batch</th><th>Facility</th><th>Quantity</th><th>Expiry date</th><th>Time remaining</th><th>Risk</th></tr></thead><tbody>{data.slice(0, 100).map(e => <tr key={e.id}><td><strong>{e.medicine}</strong><small className="cell-sub">{e.batch}</small></td><td>{e.facility}</td><td>{e.quantity} units</td><td>{e.expiry_date}</td><td>{e.days_remaining >= 0 ? `${e.days_remaining} days` : 'Expired'}</td><td><StatusBadge status={e.risk} /></td></tr>)}</tbody></table>{!data.length && <EmptyState message="There are no medicine batches to display." />}</div></section>
    </div>
  )
}

function Redistribution() {
  const { data, loading, error, reload } = useData<Proposal>('redistribution')
  const canApprove = storedRole() === 'admin'
  const [processing, setProcessing] = useState<string | null>(null)
  const [generating, setGenerating] = useState(false)
  const [actionError, setActionError] = useState('')
  const generate = async () => {
    setGenerating(true)
    setActionError('')
    try {
      await apiRequest('redistribution/generate', { method: 'POST' })
      reload()
    } catch (requestError) {
      setActionError(requestError instanceof Error ? requestError.message : 'Recommendations could not be generated')
    } finally {
      setGenerating(false)
    }
  }
  const act = async (id: string, action: 'approve' | 'reject') => {
    setProcessing(id)
    setActionError('')
    try {
      await apiRequest(`redistribution/${id}/${action}`, { method: 'POST' })
      reload()
    } catch (requestError) {
      setActionError(requestError instanceof Error ? requestError.message : 'Transfer request could not be processed')
    } finally {
      setProcessing(null)
    }
  }
  if (loading) return <Loading />
  if (error) return <DataError message={error} retry={reload} />
  return (
    <div className="page-enter">
      <PageHeader title="Redistribution Network" description="Human-authorised supply rescue opportunities between facilities." action={<button className="primary" onClick={generate} disabled={generating}><RouteIcon size={15} /> {generating ? 'Evaluating...' : 'Generate proposals'}</button>} />
      {actionError && <div className="form-error action-error" role="alert">{actionError}</div>}
      <PhotoFeature image="/assets/healthcare-pharmacy-team.jpg" alt="Healthcare team discussing a hospital visit" label="SMART REDISTRIBUTION" title="Recommendations stay reviewable." description="Potential movements are advisory; teams retain control over local approval and execution." to="/overview" action="View network overview" />
      <div className="transfer-history-link"><p>Approved proposals move through dispatch, receipt and reconciliation before destination inventory changes.</p><NavLink className="primary" to="/transfers">Open transfer history <ArrowRight size={15} /></NavLink></div>
      <div className="proposal-list">{data.map(p => (
        <section className="proposal-card card" key={p.id}>
          <div className="proposal-main">
            <div className="proposal-route"><div><span className="route-node source" /><small>FROM</small><strong>{p.source}</strong></div><div className="route-line"><Truck size={17} /><span>{p.transport_hours === null ? 'Distance unavailable' : `${p.transport_hours}h`}</span></div><div><span className="route-node destination" /><small>TO</small><strong>{p.destination}</strong></div></div>
            <div className="proposal-details"><div><small>Medicine</small><strong>{p.medicine}</strong></div><div><small>Batch</small><strong>{p.batch}</strong></div><div><small>Quantity</small><strong>{p.quantity} units</strong></div></div>
          </div>
          <aside className="score-panel"><div className="score-ring" style={{ '--score': `${p.score * 3.6}deg` } as React.CSSProperties}><strong>{p.score}</strong><small>Supply Rescue</small></div><StatusBadge status={p.status} /></aside>
          <div className="proposal-explanation"><ShieldCheck size={16} /><p><strong>Why recommended</strong>{p.explanation}</p></div>
          {p.status === 'Proposed' && <div className="proposal-actions">{canApprove ? <><button className="secondary" onClick={() => act(p.id, 'reject')} disabled={processing === p.id}>Reject</button><button className="primary" onClick={() => act(p.id, 'approve')} disabled={processing === p.id}>{processing === p.id ? 'Processing...' : 'Approve transfer'}</button></> : <span className="approval-note">Administrator approval required</span>}</div>}
        </section>
      ))}{!data.length && <EmptyState message="No transfer proposals are currently available. Generate proposals from live inventory and consumption data." />}</div>
    </div>
  )
}

function TransferHistory() {
  const { data, loading, error, reload } = useData<TransferRecord>('transfer-requests')
  const identity = useResource<CurrentUser>('auth/me')
  if (loading || identity.loading) return <Loading text="Loading transfer history..." />
  if (error) return <DataError message={error} retry={reload} />
  if (identity.error || !identity.data) return <DataError message={identity.error || 'Your account could not be loaded'} retry={identity.reload} />
  return (
    <div className="page-enter">
      <PageHeader title="Transfer History" description="Review proposal decisions, dispatch details, receipts, discrepancies and inventory reconciliation." action={<button className="secondary" onClick={reload}>Refresh</button>} />
      <PhotoFeature image="/assets/medical-supply-warehouse.jpg" alt="Medical supplies arranged in warehouse storage" label="CONTROLLED TRANSFER LIFECYCLE" title="Destination stock changes only on confirmed receipt." description="Every transition is role-restricted, timestamped and recorded with its responsible user." to="/redistribution" action="Review proposals" />
      <div className="transfer-list">{data.map(transfer => (
        <TransferLifecycleCard key={transfer.transferId} transfer={transfer} user={identity.data!} onChanged={reload} />
      ))}{!data.length && <section className="card"><EmptyState message="No transfer history is available for this account." /></section>}</div>
    </div>
  )
}

function TransferLifecycleCard({ transfer, user, onChanged }: {
  transfer: TransferRecord; user: CurrentUser; onChanged: () => void
}) {
  const [dispatchedQuantity, setDispatchedQuantity] = useState(String(transfer.approvedQuantity || ''))
  const [dispatchReference, setDispatchReference] = useState('')
  const [dispatchNotes, setDispatchNotes] = useState('')
  const [receivedQuantity, setReceivedQuantity] = useState(String(transfer.dispatchedQuantity || ''))
  const [discrepancyReason, setDiscrepancyReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const isAdmin = user.role === 'admin'
  const canDispatch = isAdmin || user.facilityId === transfer.sourceFacilityId
  const canReceive = isAdmin || user.facilityId === transfer.destinationFacilityId

  const submit = async (event: React.FormEvent<HTMLFormElement>, action: 'dispatch' | 'receive') => {
    event.preventDefault()
    setBusy(true)
    setError('')
    const body = action === 'dispatch'
      ? { dispatchedQuantity: Number(dispatchedQuantity), dispatchReference, dispatchNotes }
      : {
        receivedQuantity: Number(receivedQuantity),
        ...(Number(receivedQuantity) < transfer.dispatchedQuantity ? { discrepancyReason } : {}),
      }
    try {
      await apiRequest(`transfers/${transfer.transferId}/${action}`, { method: 'POST', body: JSON.stringify(body) })
      onChanged()
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : `Transfer could not be ${action}ed`)
    } finally {
      setBusy(false)
    }
  }

  const complete = async () => {
    if (!window.confirm(`Complete transfer ${transfer.transferId} after confirming the inventory reconciliation?`)) return
    setBusy(true)
    setError('')
    try {
      await apiRequest(`transfers/${transfer.transferId}/complete`, { method: 'POST' })
      onChanged()
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'Transfer could not be completed')
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="card transfer-card">
      <div className="transfer-card-head">
        <div><span className="eyebrow">TRANSFER · {transfer.transferId.slice(0, 8)}</span><h2>{transfer.medicine} · {transfer.source} → {transfer.destination}</h2><p>Source batch {transfer.sourceBatchNumber || 'unavailable'} · Requested {transfer.requestedQuantity} units · Approved {transfer.approvedQuantity} units</p></div>
        <StatusBadge status={transfer.status} />
      </div>
      <div className="transfer-facts">
        <div><small>Approved</small><strong>{transfer.approvedAt ? new Date(transfer.approvedAt).toLocaleString() : '—'}</strong><span>{transfer.approvedBy || '—'}</span></div>
        <div><small>Dispatched</small><strong>{transfer.dispatchedAt ? new Date(transfer.dispatchedAt).toLocaleString() : '—'}</strong><span>{transfer.dispatchedBy || transfer.dispatchReference || '—'}</span></div>
        <div><small>Received / reconciled</small><strong>{transfer.receivedAt ? new Date(transfer.receivedAt).toLocaleString() : '—'}</strong><span>{transfer.receivedBy || '—'}</span></div>
        <div><small>Completed</small><strong>{transfer.completedAt ? new Date(transfer.completedAt).toLocaleString() : '—'}</strong><span>{transfer.completedBy || '—'}</span></div>
      </div>
      {transfer.status === 'Approved' && canDispatch && <form className="transfer-action-form" onSubmit={event => submit(event, 'dispatch')}>
        <h3>Dispatch approved stock</h3><div className="inventory-form-row"><label>Quantity<input type="number" min="1" max={transfer.approvedQuantity} step="1" value={dispatchedQuantity} onChange={event => setDispatchedQuantity(event.target.value)} required /></label><label>Dispatch reference<input value={dispatchReference} onChange={event => setDispatchReference(event.target.value)} maxLength={120} required /></label></div>
        <label>Dispatch notes<input value={dispatchNotes} onChange={event => setDispatchNotes(event.target.value)} maxLength={1200} /></label>
        <button className="primary" type="submit" disabled={busy}>{busy ? 'Recording dispatch...' : 'Confirm dispatch'}</button>
      </form>}
      {transfer.status === 'Dispatched' && canReceive && <form className="transfer-action-form" onSubmit={event => submit(event, 'receive')}>
        <h3>Receive and reconcile stock</h3><div className="inventory-form-row"><label>Dispatched quantity<input value={`${transfer.dispatchedQuantity} units`} readOnly /></label><label>Received quantity<input type="number" min="0" max={transfer.dispatchedQuantity} step="1" value={receivedQuantity} onChange={event => setReceivedQuantity(event.target.value)} required /></label></div>
        {Number(receivedQuantity) < transfer.dispatchedQuantity && <label>Discrepancy reason (required)<textarea value={discrepancyReason} onChange={event => setDiscrepancyReason(event.target.value)} maxLength={1200} required /></label>}
        <button className="primary" type="submit" disabled={busy}>{busy ? 'Reconciling...' : 'Confirm receipt'}</button>
      </form>}
      {transfer.status === 'Received' && <div className="transfer-reconciliation"><ShieldCheck size={17} /><div><strong>Receipt reconciled: {transfer.receivedQuantity} of {transfer.dispatchedQuantity} units.</strong><p>Destination inventory batch {transfer.destinationBatchId || 'recorded'} is now available.{transfer.discrepancyReason ? ` Discrepancy: ${transfer.discrepancyReason}` : ''}</p></div>{canReceive && <button className="primary" onClick={complete} disabled={busy}>{busy ? 'Completing...' : 'Mark completed'}</button>}</div>}
      {transfer.status === 'Dispatched' && !canReceive && <p className="approval-note">Awaiting receipt confirmation by the assigned destination facility manager.</p>}
      {transfer.status === 'Approved' && !canDispatch && <p className="approval-note">Awaiting dispatch confirmation by the assigned source facility manager.</p>}
      {error && <div className="form-error action-error" role="alert">{error}</div>}
      {transfer.discrepancyReason && transfer.status !== 'Received' && <p className="transfer-discrepancy"><AlertTriangle size={15} /> Recorded discrepancy: {transfer.discrepancyReason}</p>}
      <details className="transfer-timeline"><summary>Transfer audit timeline ({transfer.history.length} events)</summary><ol>{[...transfer.history].reverse().map((event, index) => <li key={`${event.action}-${event.occurredAt}-${index}`}><div><strong>{event.action} · {event.status}</strong><small>{new Date(event.occurredAt).toLocaleString()} · {event.actor}</small></div>{event.notes && <p>{event.notes}</p>}</li>)}</ol></details>
    </section>
  )
}

function Procurement() {
  const { data, loading, error, reload } = useData<ProcurementRecommendation>('procurement')
  const canApprove = storedRole() === 'admin'
  const [generating, setGenerating] = useState(false)
  const [processing, setProcessing] = useState<string | null>(null)
  const [actionError, setActionError] = useState('')
  const generate = async () => {
    setGenerating(true)
    setActionError('')
    try {
      await apiRequest('procurement/generate', { method: 'POST' })
      reload()
    } catch (requestError) {
      setActionError(requestError instanceof Error ? requestError.message : 'Procurement recommendations could not be generated')
    } finally {
      setGenerating(false)
    }
  }
  const decide = async (id: string, action: 'approve' | 'reject') => {
    setProcessing(id)
    setActionError('')
    try {
      await apiRequest(`procurement/${id}/${action}`, { method: 'POST' })
      reload()
    } catch (requestError) {
      setActionError(requestError instanceof Error ? requestError.message : 'Procurement proposal could not be processed')
    } finally {
      setProcessing(null)
    }
  }
  if (loading) return <Loading />
  if (error) return <DataError message={error} retry={reload} />
  return (
    <div className="page-enter">
      <PageHeader title="Procurement Planning" description="Suggested replenishment quantities based on demand and safety-stock protections." action={<button className="primary" onClick={generate} disabled={generating}><Truck size={15} /> {generating ? 'Calculating...' : 'Generate plan'}</button>} />
      {actionError && <div className="form-error action-error" role="alert">{actionError}</div>}
      <PhotoFeature image="/assets/medical-supply-warehouse.jpg" alt="Medical supplies organized in warehouse storage" label="INTELLIGENT PROCUREMENT" title="Connect replenishment to the signals." description="Review simulated requirements alongside consumption, safety stock and estimated lead time." to="/predictions" action="Review stockout risks" />
      <section className="card subpage-chart"><CardHead title="Purchase quantity and lead-time demand" subtitle="Generated proposals compared with expected lead-time demand" />
        <Suspense fallback={<div className="chart-loading" style={{ height: 235 }}>Loading chart...</div>}>
          <ProcurementChart data={data.slice(0, 10).map(row => ({ medicine: row.medicine, purchase: row.quantity, demand: row.expectedDemand }))} />
        </Suspense>
        {!data.length && <EmptyState message="Generate a plan to view database-backed procurement quantities." />}
      </section>
      <section className="card table-card"><div className="table-wrap"><table><thead><tr><th>Medicine</th><th>Facility</th><th>Suggested quantity</th><th>Requirement date</th><th>Priority</th><th>Calculation</th><th>Action</th></tr></thead><tbody>{data.map(row => <tr key={row.id}><td><strong>{row.medicine}</strong></td><td>{row.facility}</td><td><strong>{row.quantity} units</strong></td><td>{row.required_date}</td><td><StatusBadge status={row.priority} /></td><td className="calculation">{row.explanation}</td><td>{row.status === 'Proposed' ? canApprove ? <div className="proposal-actions"><button className="secondary compact-action" onClick={() => decide(row.id, 'reject')} disabled={processing === row.id}>Reject</button><button className="primary compact-action" onClick={() => decide(row.id, 'approve')} disabled={processing === row.id}>{processing === row.id ? 'Saving...' : 'Approve'}</button></div> : <span className="approval-note">Admin review</span> : <StatusBadge status={row.status} />}</td></tr>)}</tbody></table>{!data.length && <EmptyState message="No purchase proposal is currently needed. Generate a plan after reviewing inventory and redistribution opportunities." />}</div></section>
    </div>
  )
}

function Insights() {
  const predictions = useData<Prediction>('predictions')
  const expiry = useData<Expiry>('expiry')
  const priorityPrediction = [...predictions.data]
    .filter(row => ['Critical', 'High', 'Medium'].includes(row.risk))
    .sort((a, b) => (a.days ?? Number.MAX_SAFE_INTEGER) - (b.days ?? Number.MAX_SAFE_INTEGER))[0]
  const expiryBatch = [...expiry.data]
    .filter(row => row.days_remaining >= 0 && row.days_remaining <= 30)
    .sort((a, b) => a.days_remaining - b.days_remaining)[0]
  const insights = [
    ...(priorityPrediction ? [{
      type: `${priorityPrediction.risk} stockout signal`,
      tone: 'critical',
      title: `${priorityPrediction.medicine} · ${priorityPrediction.facility}`,
      why: priorityPrediction.explanation,
      data: `${priorityPrediction.quantity} units on hand · ${priorityPrediction.daily_consumption} units/day · ${priorityPrediction.lead_time}-day lead time.`,
      next: priorityPrediction.days === null ? 'Insufficient data to estimate the date.' : `Estimated stockout in ${priorityPrediction.days.toFixed(1)} days.`,
      action: priorityPrediction.action,
      approval: 'Review by an authorised facility administrator before any inventory action.',
    }] : []),
    ...(expiryBatch ? [{
      type: 'Expiry exposure',
      tone: 'warning',
      title: `${expiryBatch.medicine} · batch ${expiryBatch.batch}`,
      why: `${expiryBatch.facility} has ${expiryBatch.quantity} units in a batch due to expire in ${expiryBatch.days_remaining} days.`,
      data: `Expiry date: ${expiryBatch.expiry_date}. The batch is ${expiryBatch.eligible ? 'eligible for operational review' : 'not eligible for transfer'}.`,
      next: 'Some quantity may remain unused by the expiry date based on recorded demand.',
      action: 'Review FEFO use and local redistribution requirements.',
      approval: 'Human and applicable operational authorisation required.',
    }] : []),
  ]
  if (predictions.loading || expiry.loading) return <Loading />
  if (predictions.error) return <DataError message={predictions.error} retry={predictions.reload} />
  if (expiry.error) return <DataError message={expiry.error} retry={expiry.reload} />
  return (
    <div className="page-enter">
      <PageHeader title="AUSHADYN Intelligence Centre" description="Explainable, deterministic insights sourced directly from application data." />
      <PhotoFeature image="/assets/healthcare-pharmacy-team.jpg" alt="Healthcare professionals discussing a hospital visit" label="AI DECISION INTELLIGENCE" title="Useful analysis, grounded in visible inputs." description="The demo uses deterministic rules and simulated data—not autonomous clinical or supply decisions." to="/predictions" action="See forecast details" />
      <div className="insight-list">{insights.map((i, idx) => <section className="card insight-card" key={`${i.type}-${idx}`}><div className={`insight-marker ${i.tone}`}><TrendingUp /></div><div className="insight-body"><div className="eyebrow">{i.type}</div><h2>{i.title}</h2><div className="insight-questions"><p><strong>WHY was it detected?</strong>{i.why}</p><p><strong>WHICH data supports it?</strong>{i.data}</p><p><strong>WHAT could happen next?</strong>{i.next}</p><p><strong>WHAT action is recommended?</strong>{i.action}</p><p><strong>WHAT needs human approval?</strong>{i.approval}</p></div></div></section>)}{!insights.length && <EmptyState message="No current stockout or expiry signals were returned for this account." />}</div>
    </div>
  )
}

function Reports() {
  const [reportType, setReportType] = useState('inventory')
  const [dateRange, setDateRange] = useState(() => {
    const currentDate = new Date()
    return {
      startDate: new Date(currentDate.getTime() - 29 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10),
      endDate: currentDate.toISOString().slice(0, 10),
    }
  })
  const { startDate, endDate } = dateRange
  const [facilityId, setFacilityId] = useState('all')
  const [medicineId, setMedicineId] = useState('all')
  const params = new URLSearchParams({ type: reportType, startDate, endDate })
  if (facilityId !== 'all') params.set('facilityId', facilityId)
  if (medicineId !== 'all') params.set('medicineId', medicineId)
  const report = useResource<ReportSummary>(`reports?${params.toString()}`)
  const facilities = useData<Facility>('facilities')
  const medicines = useData<MedicineRecord>('medicines')
  const [generating, setGenerating] = useState(false)
  const generate = () => {
    setGenerating(true)
    setTimeout(() => {
      window.print()
      setGenerating(false)
    }, 300)
  }
  const exportCsv = () => {
    const escapeCell = (value: string | number) => {
      const safe = String(value).replace(/^[=+\-@]/, prefix => `'${prefix}`)
      return `"${safe.replaceAll('"', '""')}"`
    }
    const columns = Object.keys(report.data?.rows[0] || {})
    if (!columns.length) return
    const rows = [columns, ...report.data!.rows.map(row => columns.map(column => String(row[column] ?? '')))]
    const csv = rows.map(row => row.map(escapeCell).join(',')).join('\r\n')
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }))
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = `aushadyn-${reportType}-${startDate}-to-${endDate}.csv`
    anchor.click()
    window.setTimeout(() => URL.revokeObjectURL(url), 1000)
  }
  if (facilities.loading || medicines.loading) return <Loading text="Loading report filters..." />
  if (facilities.error) return <DataError message={facilities.error} retry={facilities.reload} />
  if (medicines.error) return <DataError message={medicines.error} retry={medicines.reload} />
  const columns = Object.keys(report.data?.rows[0] || {})
  const formatCell = (value: string | number | null) => {
    if (value === null || value === '') return '—'
    if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(value)) return new Date(value).toLocaleString()
    return String(value)
  }
  const typeNames: Record<string, string> = {
    inventory: 'Inventory audit events',
    consumption: 'Consumption records',
    stockout: 'Saved stockout forecasts',
    expiry: 'Batches by expiry date',
    transfers: 'Transfer lifecycle events',
  }
  const header = (
    <div className="report-actions">
      <button className="secondary" onClick={exportCsv} disabled={!report.data?.rows.length}><Download size={16} /> Export filtered CSV</button>
      <button className="primary" onClick={generate} disabled={report.loading}><Download size={16} /> {generating ? 'Preparing...' : 'Print / Save PDF'}</button>
    </div>
  )
  return (
    <div className="page-enter">
      <PageHeader title="Reports & Analytics" description="Filter persisted operational records by date range, facility, medicine and report type." action={header} />
      <PhotoFeature image="/assets/medical-supply-warehouse.jpg" alt="Medical supplies arranged in warehouse storage" label="OPERATIONAL REPORTING" title="Review a defined operational period." description="Each report filter is applied by the API to the selected record date, not just to the displayed chart." to="/overview" action="Return to dashboard" />
      <section className="card report-filter-card">
        <div className="report-filter-grid">
          <label>Report type<select value={reportType} onChange={event => setReportType(event.target.value)}><option value="inventory">Inventory audit changes</option><option value="consumption">Consumption history</option><option value="stockout">Saved stockout forecasts</option><option value="expiry">Batch expiry dates</option><option value="transfers">Transfer lifecycle</option></select></label>
          <label>Start date<input type="date" value={startDate} max={endDate || undefined} onChange={event => setDateRange(value => ({ ...value, startDate: event.target.value }))} required /></label>
          <label>End date<input type="date" value={endDate} min={startDate || undefined} onChange={event => setDateRange(value => ({ ...value, endDate: event.target.value }))} required /></label>
          <label>Facility<select value={facilityId} onChange={event => setFacilityId(event.target.value)}><option value="all">All permitted facilities</option>{facilities.data.map(facility => <option key={facility.id} value={facility.id}>{facility.name}</option>)}</select></label>
          <label>Medicine<select value={medicineId} onChange={event => setMedicineId(event.target.value)}><option value="all">All medicines</option>{medicines.data.map(medicine => <option key={medicine.id} value={medicine.id}>{medicine.name}</option>)}</select></label>
        </div>
      </section>
      {report.loading && <Loading text="Applying report filters..." />}
      {report.error && <DataError message={report.error} retry={report.reload} />}
      {!report.loading && !report.error && report.data && <>
        <div className="report-result-summary"><strong>{report.data.total.toLocaleString()} {typeNames[report.data.reportType] || 'records'}</strong><span>{report.data.startDate} through {report.data.endDate}</span><span>{report.data.facilities} permitted facilities · {report.data.medicines} medicines</span></div>
        {report.data.truncated && <div className="form-error action-error" role="status">Results are capped at 5,000 rows. Narrow the date range before exporting to include all matching records.</div>}
        <section className="card report-preview"><div className="report-brand"><Logo /><small>FILTERED OPERATIONAL REPORT</small></div>
          <h1>{typeNames[report.data.reportType]}</h1>
          <p>Reporting period {report.data.startDate} to {report.data.endDate} · Generated {new Date(report.data.generated_at).toLocaleString()}</p>
          <p>{report.data.total} matching records. Inventory quantities are audited at the time of each change; consumption uses the recorded service date; expiry uses the batch expiry date; transfer reports include lifecycle events whose timestamps fall in the selected range.</p>
          <p className="modal-disclaimer">Operational decision support only. No clinical advice or transfer authorization is implied. Browser print can save this filtered report as PDF.</p>
        </section>
        <section className="card table-card report-results"><div className="table-wrap"><table><thead><tr>{columns.map(column => <th key={column}>{column.replaceAll(/([A-Z])/g, ' $1').replace(/^./, char => char.toUpperCase())}</th>)}</tr></thead><tbody>
          {report.data.rows.map((row, rowIndex) => <tr key={`${rowIndex}-${String(row.transferId || row.batch || row.date || '')}`}>{columns.map(column => <td key={column}>{formatCell(row[column])}</td>)}</tr>)}
        </tbody></table>{!report.data.rows.length && <EmptyState message="No records match the selected report type and filters." />}</div></section>
      </>}
    </div>
  )
}

function IntelligenceSelector({ label, value, options, disabled, allLabel, disabledLabel, onChange }: { label: string; value: string; options: Array<{ id: string; name: string }>; disabled?: boolean; allLabel?: string; disabledLabel?: string; onChange: (value: string) => void }) {
  return (
    <label className="intelligence-selector">{label}
      <select value={value} disabled={disabled} onChange={event => onChange(event.target.value)}>
        <option value="">{disabled ? disabledLabel || `Select ${label.toLowerCase()} first` : allLabel || `All ${label.toLowerCase()}s`}</option>
        {options.map(option => <option key={option.id} value={option.id}>{option.name}</option>)}
      </select>
    </label>
  )
}

function IntelligenceMetrics({ summary }: { summary: IntelligenceSummary | null }) {
  const regional = summary?.regional
  const cards = [
    ['Registered facilities', summary?.pagination.total ?? 0, 'Actual permitted records'],
    ['Critical stockout risks', regional?.critical ?? 0, 'Saved prediction records'],
    ['High-risk medicines', regional?.high ?? 0, 'Requires review'],
    ['Available inventory', regional?.totalInventory ?? 0, 'Units across the selection'],
    ['Available surplus', regional?.surplusQuantity ?? 0, 'Suggested transferable units'],
    ['Redistribution opportunities', regional?.redistributionOpportunities ?? 0, 'Proposed or approved'],
  ]
  return <div className="intelligence-kpis">{cards.map(([label, value, detail]) => <div className="intelligence-kpi card" key={String(label)}><small>{label}</small><strong>{Number(value).toLocaleString()}</strong><span>{detail}</span></div>)}</div>
}

function IntelligenceFacilityDetail({ detail, loading, error }: { detail: IntelligenceDetail | null; loading: boolean; error: string }) {
  if (loading) return <Loading text="Loading facility intelligence..." />
  if (error) return <DataError message={error} />
  if (!detail) return <EmptyState message="Select a facility marker or facility row to inspect its inventory intelligence." />
  return (
    <section className="card intelligence-detail">
      <div className="card-head"><div><h2>{detail.facility.name}</h2><p>{detail.facility.type} · {detail.facility.address || detail.facility.city || 'Address not recorded'}</p></div><span className={`status-badge ${detail.facility.recordStatus}`}>{detail.facility.recordStatus}</span></div>
      <div className="intelligence-detail-grid">
        <div><small>Facility ID</small><strong>{detail.facility.facilityId}</strong></div>
        <div><small>Medicines monitored</small><strong>{detail.medicines.length}</strong></div>
        <div><small>Critical risks</small><strong>{detail.medicines.filter(row => row.risk === 'critical').length}</strong></div>
        <div><small>Expiring batches</small><strong>{detail.medicines.reduce((count, row) => count + row.batches.filter(batch => batch.expiryDate && new Date(batch.expiryDate) <= new Date(Date.now() + 60 * 86400000)).length, 0)}</strong></div>
      </div>
      <div className="table-wrap"><table><thead><tr><th>Medicine</th><th>Available</th><th>Stockout estimate</th><th>Risk</th><th>Expiry batches</th></tr></thead><tbody>
        {detail.medicines.map(row => <tr key={row.medicineId}><td><strong>{row.medicine}</strong><small className="cell-sub">{row.genericName}</small></td><td>{row.currentStock.toLocaleString()} {row.unit}</td><td>{row.daysUntilStockout === null ? 'Not estimated' : `${row.daysUntilStockout.toFixed(1)} days`}</td><td><span className={`status-badge ${row.risk}`}>{row.risk}</span></td><td>{row.batches.length}</td></tr>)}
      </tbody></table>{!detail.medicines.length && <EmptyState message="No medicine inventory records exist for this facility." />}</div>
      {(detail.procurement.length > 0 || detail.redistribution.length > 0) && <div className="intelligence-detail-notes">
        {detail.procurement.length > 0 && <div><strong>Pending procurement</strong><span>{detail.procurement.length} requirement(s), {detail.procurement.reduce((sum, row) => sum + row.quantity, 0).toLocaleString()} units</span></div>}
        {detail.redistribution.length > 0 && <div><strong>Redistribution opportunities</strong><span>{detail.redistribution.length} proposal(s) awaiting operational review</span></div>}
      </div>}
    </section>
  )
}

function IntelligenceComparison({ comparison, leftLabel, rightLabel }: { comparison: IntelligenceComparison | null; leftLabel: string; rightLabel: string }) {
  if (!comparison) return null
  const rows: Array<[string, keyof IntelligenceComparison['left']['regional'] | 'facilities']> = [
    ['Facilities', 'facilities'],
    ['Inventory units', 'totalInventory'],
    ['Critical risks', 'critical'],
    ['High-risk medicines', 'high'],
    ['Available surplus', 'surplusQuantity'],
    ['Procurement units', 'procurementQuantity'],
    ['Redistribution opportunities', 'redistributionOpportunities'],
  ]
  return <section className="card intelligence-comparison"><div className="card-head"><div><h2>Regional comparison</h2><p>Comparison uses records permitted for this account.</p></div></div><div className="comparison-grid"><strong>Metric</strong><strong>{leftLabel}</strong><strong>{rightLabel}</strong>{rows.map(([label, key]) => <Fragment key={label}><span>{label}</span><strong>{Number(key === 'facilities' ? comparison.left.facilities : comparison.left.regional[key]).toLocaleString()}</strong><strong>{Number(key === 'facilities' ? comparison.right.facilities : comparison.right.regional[key]).toLocaleString()}</strong></Fragment>)}</div></section>
}

function IndiaIntelligence() {
  const [stateId, setStateId] = useState('')
  const [districtId, setDistrictId] = useState('')
  const [city, setCity] = useState('')
  const [selectedFacilityId, setSelectedFacilityId] = useState<string | null>(null)
  const [leftStateId, setLeftStateId] = useState('')
  const [leftDistrictId, setLeftDistrictId] = useState('')
  const [rightStateId, setRightStateId] = useState('')
  const [rightDistrictId, setRightDistrictId] = useState('')
  const states = useData<{ id: string; code: string; name: string }>('intelligence/locations/states')
  const districts = useOptionalData<{ id: string; code: string; name: string; stateId: string }>(stateId ? `intelligence/locations/districts?stateId=${encodeURIComponent(stateId)}` : null)
  const cities = useOptionalData<{ id: string; name: string }>(stateId || districtId ? `intelligence/locations/cities?${new URLSearchParams({ ...(stateId ? { stateId } : {}), ...(districtId ? { districtId } : {}) }).toString()}` : null)
  const summaryPath = `intelligence/summary?${new URLSearchParams({ page: '1', limit: '100', ...(stateId ? { stateId } : {}), ...(districtId ? { districtId } : {}), ...(city ? { city } : {}) }).toString()}`
  const summary = useResource<IntelligenceSummary>(summaryPath)
  const detail = useOptionalResource<IntelligenceDetail>(selectedFacilityId ? `intelligence/facilities/${selectedFacilityId}` : null)
  const leftDistricts = useOptionalData<{ id: string; code: string; name: string; stateId: string }>(leftStateId ? `intelligence/locations/districts?stateId=${encodeURIComponent(leftStateId)}` : null)
  const rightDistricts = useOptionalData<{ id: string; code: string; name: string; stateId: string }>(rightStateId ? `intelligence/locations/districts?stateId=${encodeURIComponent(rightStateId)}` : null)
  const comparisonPath = leftStateId || leftDistrictId || rightStateId || rightDistrictId
    ? `intelligence/compare?${new URLSearchParams({ ...(leftStateId ? { leftStateId } : {}), ...(leftDistrictId ? { leftDistrictId } : {}), ...(rightStateId ? { rightStateId } : {}), ...(rightDistrictId ? { rightDistrictId } : {}) }).toString()}`
    : null
  const comparison = useOptionalResource<IntelligenceComparison>(comparisonPath)
  const reset = () => { setStateId(''); setDistrictId(''); setCity(''); setSelectedFacilityId(null) }
  const selectState = (value: string) => { setStateId(value); setDistrictId(''); setCity(''); setSelectedFacilityId(null) }
  const selectDistrict = (value: string) => { setDistrictId(value); setCity(''); setSelectedFacilityId(null) }
  const facilities = summary.data?.facilities || []

  const noGeography = !states.loading && states.data.length === 0

  return (
    <div className="page-enter">
      <PageHeader
        title="India Intelligence"
        description="Explore actual healthcare supply records by country, state, district and city."
        action={
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <button className="secondary" onClick={reset}>Reset filters</button>
          </div>
        }
      />

      {noGeography && (
        <div className="intel-empty-banner">
          <AlertTriangle size={18} />
          <div>
            <strong>India geography data not yet loaded</strong>
            <p>
              State filters use the supported India state catalog. Run
              <code> npm run migrate:geography --prefix server </code> from the project root to
              load it and link legacy demo facilities. District filters show only districts assigned
              to facility records; city options come from recorded facility locations.
            </p>
          </div>
        </div>
      )}

      <section className="card intelligence-controls">
        <div className="intelligence-country"><MapPinned size={18} /><div><small>COUNTRY</small><strong>India</strong><span>Primary supported network</span></div></div>
        <IntelligenceSelector label="State / Union Territory" value={stateId} options={states.data} allLabel="All states / union territories" onChange={selectState} />
        <IntelligenceSelector label="District" value={districtId} options={districts.data} disabled={!stateId || districts.loading || !districts.data.length} allLabel="All districts" disabledLabel={!stateId ? 'Select state first' : districts.loading ? 'Loading districts...' : 'No districts loaded'} onChange={selectDistrict} />
        <IntelligenceSelector label="City" value={city} options={cities.data} disabled={!stateId || cities.loading || !cities.data.length} allLabel="All cities" disabledLabel={!stateId ? 'Select state first' : cities.loading ? 'Loading cities...' : 'No facility city data'} onChange={setCity} />
      </section>
      {states.error && <DataError message={states.error} retry={states.reload} />}
      {summary.loading && <Loading text="Loading regional intelligence..." />}
      {summary.error && <DataError message={summary.error} retry={summary.reload} />}
      {!summary.loading && !summary.error && <><IntelligenceMetrics summary={summary.data} />
        <section className="intelligence-workspace">
          <div className="card intelligence-map-card"><div className="card-head"><div><h2>Healthcare supply network</h2><p>{summary.data?.pagination.total || 0} permitted facilities in this view · markers require coordinates</p></div><span className="live-pill"><span /> Database view</span></div>
            <Suspense fallback={<div className="india-map india-map-loading">Loading interactive map...</div>}>
              <IntelligenceMap facilities={facilities} selectedFacilityId={selectedFacilityId} onSelect={setSelectedFacilityId} />
            </Suspense>
          </div>
          <section className="card intelligence-facility-list"><div className="card-head"><div><h2>Facilities</h2><p>Select a hospital or facility for medicine intelligence.</p></div></div><div className="facility-intelligence-list">
            {facilities.map(facility => <button className={`facility-intelligence-row${selectedFacilityId === facility.id ? ' selected' : ''}`} key={facility.id} onClick={() => setSelectedFacilityId(facility.id)}><span className={`facility-risk-dot ${facility.metrics.critical ? 'critical' : facility.metrics.high ? 'high' : 'healthy'}`} /><span><strong>{facility.name}</strong><small>{facility.facilityId} · {facility.type} · {facility.city || 'City not recorded'}</small></span><em>{facility.metrics.totalInventory.toLocaleString()} units</em></button>)}
            {!facilities.length && <EmptyState message={noGeography ? 'Register facilities with verified coordinates to see them on the map.' : 'No registered facilities match this location filter.'} />}
          </div></section>
        </section>
        <IntelligenceFacilityDetail detail={detail.data} loading={detail.loading} error={detail.error} />
        <section className="card intelligence-compare-controls"><div className="card-head"><div><h2>Compare regions</h2><p>Choose two states or districts to compare actual supply signals.</p></div></div><div className="compare-selectors">
          <div><strong>Region A</strong><IntelligenceSelector label="State" value={leftStateId} options={states.data} allLabel="All states" onChange={value => { setLeftStateId(value); setLeftDistrictId('') }} /><IntelligenceSelector label="District" value={leftDistrictId} options={leftDistricts.data} disabled={!leftStateId || leftDistricts.loading} allLabel="All districts" onChange={setLeftDistrictId} /></div>
          <div><strong>Region B</strong><IntelligenceSelector label="State" value={rightStateId} options={states.data} allLabel="All states" onChange={value => { setRightStateId(value); setRightDistrictId('') }} /><IntelligenceSelector label="District" value={rightDistrictId} options={rightDistricts.data} disabled={!rightStateId || rightDistricts.loading} allLabel="All districts" onChange={setRightDistrictId} /></div>
        </div></section>
        {comparison.loading && <Loading text="Comparing regional records..." />}
        {comparison.error && <DataError message={comparison.error} />}
        <IntelligenceComparison comparison={comparison.data} leftLabel={leftDistricts.data.find(row => row.id === leftDistrictId)?.name || states.data.find(row => row.id === leftStateId)?.name || 'Region A'} rightLabel={rightDistricts.data.find(row => row.id === rightDistrictId)?.name || states.data.find(row => row.id === rightStateId)?.name || 'Region B'} />
      </>}
    </div>
  )
}

function SettingsPage() {
  const [threshold, setThreshold] = useState(storedSafetyThreshold)
  const [mandatoryReview, setMandatoryReview] = useState(() => localStorage.getItem('mediguard-mandatory-review') !== 'false')
  const [organisation, setOrganisation] = useState(() => localStorage.getItem('mediguard-organisation') || 'AUSHADYN Network')
  const [environment, setEnvironment] = useState(() => localStorage.getItem('mediguard-environment') || 'Demonstration')
  useEffect(() => localStorage.setItem('mediguard-safety-threshold', String(threshold)), [threshold])
  useEffect(() => localStorage.setItem('mediguard-mandatory-review', String(mandatoryReview)), [mandatoryReview])
  useEffect(() => localStorage.setItem('mediguard-organisation', organisation), [organisation])
  useEffect(() => localStorage.setItem('mediguard-environment', environment), [environment])
  return (
    <div className="page-enter">
      <PageHeader title="Settings" description="Configure workspace preferences and network assumptions." />
      <PhotoFeature image="/assets/healthcare-pharmacy-team.jpg" alt="Healthcare professionals coordinating care" label="SECURE WORKSPACE" title="Keep people accountable for supply decisions." description="Workspace preferences are stored locally; approvals remain protected by server-side role checks." to="/reports" action="Review reporting" />
      <div className="settings-grid"><section className="card settings-card"><h2>Workspace</h2><label>Organisation name<input value={organisation} onChange={event => setOrganisation(event.target.value)} maxLength={120} /></label><label>Environment<select value={environment} onChange={event => setEnvironment(event.target.value)}><option>Demonstration</option><option>Development</option></select></label></section><section className="card settings-card"><h2>Intelligence assumptions</h2><label>Safety-stock threshold<div className="range-row"><input type="range" min="0" max="100" value={threshold} onChange={event => setThreshold(Number(event.target.value))} /><strong>{threshold}%</strong></div></label><label>Redistribution review<div className="toggle-row"><span>Mandatory human review</span><button className={`toggle${mandatoryReview ? ' on' : ''}`} role="switch" aria-checked={mandatoryReview} onClick={() => setMandatoryReview(value => !value)}><span /></button></div></label><p className="settings-note">These are local display preferences. Server-side recommendations always require authorised approval.</p></section></div>
    </div>
  )
}

function OnboardingScreen({ user }: { user: CurrentUser }) {
  const navigate = useNavigate()
  const isDemo = isDemoEmail(user.email)
  if (isDemo) return null // demo users always see the full dashboard
  return (
    <div className="onboarding-screen">
      <div className="onboarding-icon"><Building2 size={34} /></div>
      <h1>Welcome to AUSHADYN, {user.fullName.split(' ')[0]}.</h1>
      <p>
        Your workspace is ready. Add your healthcare facility and medicines to begin tracking inventory,
        forecasting stockouts and exploring redistribution opportunities.
      </p>
      <div className="onboarding-actions">
        <button className="primary" onClick={() => navigate('/facilities')}>
          <Building2 size={15} /> Add Your First Facility
        </button>
        <button className="secondary" onClick={() => navigate('/inventory')}>
          <Boxes size={15} /> Go to Inventory
        </button>
      </div>
      <div className="onboarding-step-grid">
        <div className="onboarding-step">
          <span className="step-num">1</span>
          <strong>Add a facility</strong>
          <p>Register your hospital or health centre with its location and contact details.</p>
        </div>
        <div className="onboarding-step">
          <span className="step-num">2</span>
          <strong>Add medicines</strong>
          <p>Build your medicine catalogue with generic names, categories and stock thresholds.</p>
        </div>
        <div className="onboarding-step">
          <span className="step-num">3</span>
          <strong>Record inventory</strong>
          <p>Enter available quantities, batch numbers and expiry dates for each medicine.</p>
        </div>
        <div className="onboarding-step">
          <span className="step-num">4</span>
          <strong>Explore the dashboard</strong>
          <p>Stockout predictions and redistribution suggestions appear once real data exists.</p>
        </div>
      </div>
      <p className="onboarding-note">
        <strong>No demo data is shown for your account.</strong> Analytics and predictions become available
        once you have added inventory records with consumption history. This keeps your workspace clean
        and free from simulated data.
      </p>
    </div>
  )
}

function ProtectedApp() {
  return storedToken() ? <Shell /> : <Navigate to="/login" replace />
}

export default function App() {
  return (
    <Routes>
        <Route path="/" element={<HomePage />} />
        <Route path="/login" element={<Login />} />
        <Route path="/register" element={<Register />} />
        <Route path="/forgot-password" element={<ForgotPassword />} />
        <Route path="/reset-password" element={<Navigate to="/forgot-password" replace />} />
        <Route path="/*" element={<ProtectedApp />} />
    </Routes>
  )
}
