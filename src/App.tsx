import { Navigate, Outlet, Route, Routes } from 'react-router-dom'
import { useAuth } from './context/AuthContext'
import Login from './pages/Login'
import Overview from './pages/Overview'
import Dashboard from './pages/Dashboard'
import ClientPage from './pages/ClientPage'
import Leads from './pages/Leads'
import Termine from './pages/Termine'
import Zentrale from './pages/Zentrale'
import Produktion from './pages/Produktion'
import Tasks from './pages/Tasks'
import Calendar from './pages/Calendar'
import Posting from './pages/Posting'
import Ofen from './pages/Ofen'
import Werkstatt from './pages/Werkstatt'
import Umsatz from './pages/Umsatz'
import Medien from './pages/Medien'
import Finances from './pages/Finances'
import Monate from './pages/Monate'
import Team from './pages/Team'
import Trash from './pages/Trash'
import Performance from './pages/Performance'
import Analytics from './pages/Analytics'
import Invoices from './pages/Invoices'
import Fernseher from './pages/Fernseher'
import Inspirations from './pages/Inspirations'
import Lexikon from './pages/Lexikon'
import Postfach from './pages/Postfach'
import Settings from './pages/Settings'
import Firma from './pages/Firma'
import Chat from './pages/Chat'
import Mehr from './pages/Mehr'
import Automatik from './pages/Automatik'
import Anleitung from './pages/Anleitung'
import Dokumente from './pages/Dokumente'
import Zeiten from './pages/Zeiten'
import SchnittListe from './pages/SchnittListe'
import SchnittRaum from './pages/SchnittRaum'
import ContractSign from './pages/ContractSign'
import KundenFreigabe from './pages/KundenFreigabe'
import KundenPortal from './pages/KundenPortal'
import Layout from './components/Layout'
import Spinner from './components/Spinner'
import { lazy, Suspense } from 'react'

// Nur beim Entwickeln: Fernseher und Produktion mit Beispieldaten ansehen (ohne Login, ohne echte Daten).
const Vorschau = import.meta.env.DEV ? lazy(() => import('./vorschau/Vorschau')) : null

function ProtectedRoute({ children }: { children: React.ReactNode }) {
  const { session, loading, zuruecksetzen } = useAuth()
  if (loading) {
    return (
      <div className="center" style={{ height: '100vh' }}>
        <Spinner />
      </div>
    )
  }
  if (!session) return <Navigate to="/login" replace />
  // Wer ueber den Zuruecksetzen-Link kommt, hat zwar eine gueltige Sitzung --
  // soll aber erst ein neues Passwort setzen, bevor die App aufgeht. Sonst
  // steht man in der App und das alte Passwort gilt weiter.
  if (zuruecksetzen) return <Login />
  return <>{children}</>
}

/**
 * Die Schale (Leiste, Kopf, Assistent, Glocke ...) bleibt beim Tab-Wechsel
 * stehen -- vorher wurde sie bei jedem Wechsel neu aufgebaut und hat alles
 * neu geladen. Nur der Inhalt (Outlet) wechselt.
 */
function Schale() {
  return <ProtectedRoute><Layout><Outlet /></Layout></ProtectedRoute>
}

export default function App() {
  const { session, loading, zuruecksetzen } = useAuth()

  return (
    <Routes>
      <Route path="/vertrag/:token" element={<ContractSign />} />
      <Route path="/freigabe/:token" element={<KundenFreigabe />} />
      <Route path="/portal/:token" element={<KundenPortal />} />
      <Route
        path="/login"
        element={loading ? null : session && !zuruecksetzen ? <Navigate to="/" replace /> : <Login />}
      />
      {Vorschau && <Route path="/vorschau/:was" element={<Suspense fallback={null}><Vorschau /></Suspense>} />}
      <Route path="/tv" element={<ProtectedRoute><Fernseher /></ProtectedRoute>} />
      <Route element={<Schale />}>
        {/* Videos (frueher Backstube): Fertig -> Bereit zum Posten -> Gepostet */}
        <Route path="/zeiten" element={<Zeiten />} />
        <Route path="/schnitt" element={<SchnittListe />} />
        <Route path="/schnitt/:id" element={<SchnittRaum />} />
        <Route path="/ofen" element={<Ofen />} />
        <Route path="/videos" element={<Ofen />} />
        <Route path="/werkstatt" element={<Werkstatt />} />
        <Route path="/umsatz" element={<Umsatz />} />
        <Route path="/" element={<Overview />} />
        <Route path="/kunden" element={<Dashboard />} />
        <Route path="/brand" element={<Navigate to="/kunden" replace />} />
        <Route path="/uebersicht" element={<Navigate to="/" replace />} />
        <Route path="/client/:id" element={<ClientPage />} />
        <Route path="/leads" element={<Leads />} />
        <Route path="/termine" element={<Termine />} />
        <Route path="/zentrale" element={<Zentrale />} />
        <Route path="/aufgaben" element={<Tasks />} />
        <Route path="/plan" element={<Posting />} />
        <Route path="/upload" element={<Navigate to="/plan" replace />} />
        <Route path="/posting" element={<Navigate to="/plan" replace />} />
        {/* Produktion laeuft seit 28.10.2026 komplett ueber die Backstube */}
        <Route path="/produktion" element={<Produktion />} />
        <Route path="/medien" element={<Medien />} />
        <Route path="/kalender" element={<Calendar />} />
        <Route path="/leistung" element={<Performance />} />
        <Route path="/analyse" element={<Analytics />} />
        <Route path="/finanzen" element={<Finances />} />
        <Route path="/monate" element={<Monate />} />
        <Route path="/rechnungen" element={<Invoices />} />
        <Route path="/inspirationen" element={<Inspirations />} />
        <Route path="/lexikon" element={<Lexikon />} />
        <Route path="/postfach" element={<Postfach />} />
        <Route path="/team" element={<Team />} />
        <Route path="/einstellungen" element={<Settings />} />
        <Route path="/firma" element={<Firma />} />
        <Route path="/dokumente" element={<Dokumente />} />
        <Route path="/papierkorb" element={<Trash />} />
        <Route path="/mehr" element={<Mehr />} />
        <Route path="/automatik" element={<Automatik />} />
        <Route path="/pilot" element={<Navigate to="/automatik" replace />} />
        <Route path="/anleitung" element={<Anleitung />} />
        <Route path="/chat" element={<Chat />} />
        <Route path="/chat/:id" element={<Chat />} />
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  )
}
