import { Link, Route, Routes } from "react-router-dom";
import { Layout } from "./components/Layout";
import { HomePage } from "./pages/HomePage";
import { ExploreFacilitiesPage } from "./pages/ExploreFacilitiesPage";
import { FacilityDetailsPage } from "./pages/FacilityDetailsPage";
import { RegisterFacilityPage } from "./pages/RegisterFacilityPage";
import { UserDashboardPage } from "./pages/UserDashboardPage";
import { OwnerDashboardPage } from "./pages/OwnerDashboardPage";
import { AboutPage } from "./pages/AboutPage";
import { LoginPage } from "./pages/LoginPage";
import { SignUpPage } from "./pages/SignUpPage";
import "./App.css";

function NotFoundPage() {
  return (
    <div className="page-container">
      <div className="no-results details-state-box">
        <h2>Page not found</h2>
        <p>The page you are looking for does not exist.</p>
        <Link to="/" className="btn-primary-link">
          Go back home
        </Link>
      </div>
    </div>
  );
}

function App() {
  return (
    <Routes>
      <Route element={<Layout />}>
        <Route path="/" element={<HomePage />} />
        <Route path="/facilities" element={<ExploreFacilitiesPage />} />
        <Route path="/facilities/:id" element={<FacilityDetailsPage />} />
        <Route path="/facilities/:id/edit" element={<RegisterFacilityPage />} />
        <Route path="/register-facility" element={<RegisterFacilityPage />} />
        <Route path="/dashboard" element={<UserDashboardPage />} />
        <Route path="/my-bookings" element={<UserDashboardPage />} />
        <Route path="/owner/dashboard" element={<OwnerDashboardPage />} />
        <Route path="/about" element={<AboutPage />} />
        <Route path="/login" element={<LoginPage />} />
        <Route path="/signup" element={<SignUpPage />} />
        <Route path="*" element={<NotFoundPage />} />
      </Route>
    </Routes>
  );
}

export default App;
