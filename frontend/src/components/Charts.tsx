import {
  Area, AreaChart, Bar, BarChart, CartesianGrid, Cell, Pie, PieChart,
  ResponsiveContainer, Tooltip, XAxis, YAxis,
} from 'recharts'

type TrendPoint = { date: string; actual: number; forecast: number }
type DashboardTrendPoint = { day: string; actual: number; forecast: number }
type InventoryHealthPoint = { name: string; value: number; color: string }
type FacilityInventoryPoint = { facility: string; available: number }
type ProcurementPoint = { medicine: string; purchase: number; demand: number }

export function DashboardDemandChart({ data }: { data: DashboardTrendPoint[] }) {
  return (
    <ResponsiveContainer width="100%" height={225}>
      <AreaChart data={data} margin={{ top: 12, right: 12, left: -18, bottom: 0 }}>
        <defs><linearGradient id="consumption" x1="0" y1="0" x2="0" y2="1"><stop offset="5%" stopColor="#4568c8" stopOpacity={0.2}/><stop offset="95%" stopColor="#4568c8" stopOpacity={0}/></linearGradient></defs>
        <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--border)" />
        <XAxis dataKey="day" axisLine={false} tickLine={false} tick={{ fill: 'var(--muted)', fontSize: 11 }} />
        <YAxis axisLine={false} tickLine={false} tick={{ fill: 'var(--muted)', fontSize: 11 }} />
        <Tooltip contentStyle={{ borderRadius: 10, border: '1px solid var(--border)', background: 'var(--card)' }} />
        <Area type="monotone" dataKey="actual" name="Consumption" stroke="#4568c8" strokeWidth={2.5} fill="url(#consumption)" />
        <Area type="monotone" dataKey="forecast" name="Forecast" stroke="#2aa989" strokeWidth={2} strokeDasharray="5 5" fill="none" />
      </AreaChart>
    </ResponsiveContainer>
  )
}

export function InventoryHealthChart({ data }: { data: InventoryHealthPoint[] }) {
  return (
    <ResponsiveContainer width="100%" height={190}>
      <PieChart><Pie data={data} dataKey="value" innerRadius={58} outerRadius={79} paddingAngle={3} stroke="none">
        {data.map((entry, index) => <Cell key={index} fill={entry.color} />)}
      </Pie><Tooltip /></PieChart>
    </ResponsiveContainer>
  )
}

export function FacilityInventoryChart({ data }: { data: FacilityInventoryPoint[] }) {
  return (
    <ResponsiveContainer width="100%" height={210}>
      <BarChart data={data} margin={{ top: 6, right: 8, left: -18, bottom: 0 }}>
        <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--border)" />
        <XAxis dataKey="facility" axisLine={false} tickLine={false} tick={{ fill: 'var(--muted)', fontSize: 10 }} />
        <YAxis axisLine={false} tickLine={false} tick={{ fill: 'var(--muted)', fontSize: 10 }} />
        <Tooltip contentStyle={{ borderRadius: 10, border: '1px solid var(--border)', background: 'var(--card)' }} />
        <Bar dataKey="available" name="Available units" fill="#5473ce" radius={[5, 5, 0, 0]} />
      </BarChart>
    </ResponsiveContainer>
  )
}

export function PredictionTrendChart({ data }: { data: TrendPoint[] }) {
  return (
    <ResponsiveContainer width="100%" height={245}>
      <AreaChart data={data} margin={{ top: 10, right: 16, left: 0, bottom: 0 }}>
        <defs><linearGradient id="prediction-consumption" x1="0" y1="0" x2="0" y2="1"><stop offset="5%" stopColor="#2563eb" stopOpacity={.2} /><stop offset="95%" stopColor="#2563eb" stopOpacity={0} /></linearGradient></defs>
        <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--border)" />
        <XAxis dataKey="date" tickFormatter={value => new Date(`${value}T00:00:00`).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })} axisLine={false} tickLine={false} tick={{ fill: 'var(--muted)', fontSize: 12 }} />
        <YAxis axisLine={false} tickLine={false} tick={{ fill: 'var(--muted)', fontSize: 12 }} />
        <Tooltip />
        <Area type="monotone" dataKey="actual" name="Consumption" stroke="#2563eb" strokeWidth={2} fill="url(#prediction-consumption)" />
        <Area type="monotone" dataKey="forecast" name="Demand estimate" stroke="#0d9488" strokeWidth={2} strokeDasharray="5 5" fill="none" />
      </AreaChart>
    </ResponsiveContainer>
  )
}

export function ProcurementChart({ data }: { data: ProcurementPoint[] }) {
  return (
    <ResponsiveContainer width="100%" height={235}>
      <BarChart data={data} margin={{ top: 8, right: 15, left: 0, bottom: 28 }}>
        <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--border)" />
        <XAxis dataKey="medicine" interval={0} angle={-18} textAnchor="end" height={55} axisLine={false} tickLine={false} tick={{ fill: 'var(--muted)', fontSize: 11 }} />
        <YAxis axisLine={false} tickLine={false} tick={{ fill: 'var(--muted)', fontSize: 12 }} />
        <Tooltip />
        <Bar dataKey="demand" name="Expected demand" fill="#22d3ee" radius={[4, 4, 0, 0]} />
        <Bar dataKey="purchase" name="Suggested purchase" fill="#2563eb" radius={[4, 4, 0, 0]} />
      </BarChart>
    </ResponsiveContainer>
  )
}
