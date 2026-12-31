import React from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import '@fontsource/ibm-plex-sans/400.css';
import '@fontsource/ibm-plex-sans/500.css';
import '@fontsource/ibm-plex-sans/600.css';
import '@fontsource/ibm-plex-mono/400.css';
import '@fontsource/ibm-plex-mono/500.css';
import '@fontsource/ibm-plex-mono/600.css';
import './styles.css';
import { Layout } from './components/Layout';
import { BuildingPage } from './pages/Building';
import { AhuPage } from './pages/Ahu';
import { ProblemsPage } from './pages/Problems';
import { EnergyPage } from './pages/Energy';
import { EquipmentPage } from './pages/Equipment';
import { ElectricalPage } from './pages/Electrical';
import { ComfortPage } from './pages/Comfort';
import { SafetyPage } from './pages/Safety';
import { ReportsPage } from './pages/Reports';
import { ApprovalsPage } from './pages/Approvals';
import { PlantPage } from './pages/Plant';
import { IssuesPage } from './pages/Issues';

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <BrowserRouter>
      <Routes>
        <Route element={<Layout />}>
          <Route path="/" element={<Navigate to="/building" replace />} />
          <Route path="/building" element={<BuildingPage />} />
          <Route path="/building/:floor" element={<BuildingPage />} />
          <Route path="/ahu/:id" element={<AhuPage />} />
          <Route path="/ahu/:id/:tab" element={<AhuPage />} />
          <Route path="/issues" element={<IssuesPage />} />
          <Route path="/problems" element={<ProblemsPage />} />
          <Route path="/plant" element={<PlantPage />} />
          <Route path="/energy" element={<EnergyPage />} />
          <Route path="/equipment" element={<EquipmentPage />} />
          <Route path="/electrical" element={<ElectricalPage />} />
          <Route path="/comfort" element={<ComfortPage />} />
          <Route path="/safety" element={<SafetyPage />} />
          <Route path="/reports" element={<ReportsPage />} />
          <Route path="/approvals" element={<ApprovalsPage />} />
          <Route path="*" element={<Navigate to="/building" replace />} />
        </Route>
      </Routes>
    </BrowserRouter>
  </React.StrictMode>,
);
