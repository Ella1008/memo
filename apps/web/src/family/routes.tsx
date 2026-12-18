import type { ComponentType, ReactNode } from "react";
import { Navigate, Route, Routes } from "react-router";
import { CognitionPage } from "./Cognition.tsx";
import { FamilyLogin, FamilyShell } from "./Family.tsx";
import { CarePage, ElderPage, MaterialsPage, PrivacyPage } from "./Manage.tsx";
import { FamilyCalendar, PlacesPage } from "./Places.tsx";
import { ActivityRecordsPage, CareRecordsPage } from "./Records.tsx";
import { InteractionsPage, NotificationsPage, ReportsPage, TodayPage, TripsPage } from "./Today.tsx";

export default function FamilyRoutes({ Gate }: { Gate: ComponentType<{ kind: "elder" | "family"; login: ReactNode; children: ReactNode }> }) {
  return (
    <Gate kind="family" login={<FamilyLogin />}>
      <Routes>
        <Route element={<FamilyShell />}>
          <Route index element={<TodayPage />} /><Route path="elder" element={<ElderPage />} /><Route path="care" element={<CarePage />} /><Route path="calendar" element={<FamilyCalendar />} /><Route path="activities" element={<ActivityRecordsPage />} /><Route path="care-records" element={<CareRecordsPage />} /><Route path="places" element={<PlacesPage />} />
          <Route path="materials" element={<MaterialsPage />} /><Route path="trips" element={<TripsPage />} /><Route path="notifications" element={<NotificationsPage />} /><Route path="reports" element={<ReportsPage />} /><Route path="interactions" element={<InteractionsPage />} /><Route path="cognition" element={<CognitionPage />} /><Route path="privacy" element={<PrivacyPage />} />
          <Route path="*" element={<Navigate to="/family" replace />} />
        </Route>
      </Routes>
    </Gate>
  );
}
