import { useEffect, useState } from "react";
import { Link, NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import { ArrowRight, LogOut, Menu, Trophy, UserCheck, X } from "lucide-react";
import { useAuth } from "../context/AuthContext";

export function Layout() {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const { user, logout } = useAuth();

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: "auto" });
  }, [pathname]);

  const closeMobileMenu = () => setMobileMenuOpen(false);

  async function handleLogout() {
    await logout();
    closeMobileMenu();
    navigate("/", { state: { authNotice: "You have been logged out." } });
  }

  return (
    <div className="app">
      {/* Navigation */}
      <header className="navbar-wrapper">
        <nav className="navbar" aria-label="Main navigation">
          <Link to="/" className="brand">
            <span className="brand-icon">
              <Trophy size={22} />
            </span>
            <span>PlaySpace</span>
          </Link>

          <div className="nav-links">
            <NavLink
              to="/"
              end
              className={({ isActive }) => (isActive ? "active" : "")}
            >
              Home
            </NavLink>
            <NavLink
              to="/facilities"
              className={({ isActive }) => (isActive ? "active" : "")}
            >
              Explore Facilities
            </NavLink>

            {user?.role === "owner" && (
              <NavLink
                to="/owner/dashboard"
                className={({ isActive }) => (isActive ? "active" : "")}
              >
                Owner Dashboard
              </NavLink>
            )}

            {user && (
              <NavLink
                to="/dashboard"
                className={({ isActive }) => (isActive ? "active" : "")}
              >
                {user.role === "owner" ? "My Bookings" : "User Dashboard"}
              </NavLink>
            )}

            {(!user || user.role === "owner") && (
              <NavLink
                to="/register-facility"
                className={({ isActive }) => (isActive ? "active" : "")}
              >
                Register Facility
              </NavLink>
            )}

            <NavLink
              to="/about"
              className={({ isActive }) => (isActive ? "active" : "")}
            >
              About Us
            </NavLink>
          </div>

          <div className="nav-actions">
            {user ? (
              <div className="user-session-bar">
                <span className="user-pill" title={user.email}>
                  <UserCheck size={15} />
                  <span>{user.full_name}</span>
                  <small>{user.role === "owner" ? "Owner" : "Player"}</small>
                </span>
                <button
                  type="button"
                  className="logout-btn"
                  onClick={handleLogout}
                >
                  <LogOut size={15} />
                  <span>Log Out</span>
                </button>
              </div>
            ) : (
              <>
                <Link to="/login" className="nav-auth-btn login-btn">
                  <span>Log In</span>
                </Link>

                <Link to="/signup" className="nav-auth-btn signup-btn">
                  <span>Sign Up</span>
                  <ArrowRight size={15} />
                </Link>
              </>
            )}
          </div>

          <button
            type="button"
            className="mobile-menu"
            aria-label={mobileMenuOpen ? "Close menu" : "Open menu"}
            aria-expanded={mobileMenuOpen}
            onClick={() => setMobileMenuOpen((prev) => !prev)}
          >
            {mobileMenuOpen ? <X size={23} /> : <Menu size={23} />}
          </button>
        </nav>

        {mobileMenuOpen && (
          <div className="mobile-drawer" role="region" aria-label="Mobile menu">
            <NavLink
              to="/"
              end
              onClick={closeMobileMenu}
              className={({ isActive }) => (isActive ? "active" : "")}
            >
              Home
            </NavLink>
            <NavLink
              to="/facilities"
              onClick={closeMobileMenu}
              className={({ isActive }) => (isActive ? "active" : "")}
            >
              Explore Facilities
            </NavLink>

            {user?.role === "owner" && (
              <NavLink
                to="/owner/dashboard"
                onClick={closeMobileMenu}
                className={({ isActive }) => (isActive ? "active" : "")}
              >
                Owner Dashboard
              </NavLink>
            )}

            {user && (
              <NavLink
                to="/dashboard"
                onClick={closeMobileMenu}
                className={({ isActive }) => (isActive ? "active" : "")}
              >
                {user.role === "owner" ? "My Bookings" : "User Dashboard"}
              </NavLink>
            )}

            {(!user || user.role === "owner") && (
              <NavLink
                to="/register-facility"
                onClick={closeMobileMenu}
                className={({ isActive }) => (isActive ? "active" : "")}
              >
                Register Facility
              </NavLink>
            )}

            <NavLink
              to="/about"
              onClick={closeMobileMenu}
              className={({ isActive }) => (isActive ? "active" : "")}
            >
              About Us
            </NavLink>

            {user ? (
              <div className="mobile-user-box">
                <div className="user-pill">
                  <UserCheck size={15} />
                  <span>{user.full_name}</span>
                  <small>{user.role === "owner" ? "Owner" : "Player"}</small>
                </div>
                <button
                  type="button"
                  className="logout-btn mobile-logout-btn"
                  onClick={handleLogout}
                >
                  <LogOut size={15} />
                  <span>Log Out</span>
                </button>
              </div>
            ) : (
              <div className="mobile-drawer-actions">
                <Link
                  to="/login"
                  onClick={closeMobileMenu}
                  className="nav-auth-btn mobile-auth-btn"
                >
                  <span>Log In</span>
                </Link>
                <Link
                  to="/signup"
                  onClick={closeMobileMenu}
                  className="nav-auth-btn mobile-auth-btn"
                >
                  <span>Sign Up</span>
                  <ArrowRight size={15} />
                </Link>
              </div>
            )}
          </div>
        )}
      </header>

      <main className="main-content">
        <Outlet />
      </main>

      {/* Footer */}
      <footer className="footer">
        <div className="footer-inner">
          <Link to="/" className="brand">
            <span className="brand-icon">
              <Trophy size={20} />
            </span>

            <span>PlaySpace</span>
          </Link>

          <p>More play. Less hassle.</p>

          <div className="footer-links">
            <Link to="/">Home</Link>
            <Link to="/facilities">Explore Facilities</Link>
            {user?.role === "owner" && (
              <Link to="/owner/dashboard">Owner Dashboard</Link>
            )}
            {user && (
              <Link to="/dashboard">
                {user.role === "owner" ? "My Bookings" : "User Dashboard"}
              </Link>
            )}
            {(!user || user.role === "owner") && (
              <Link to="/register-facility">Register Facility</Link>
            )}
            <Link to="/about">About Us</Link>
            {!user && (
              <>
                <Link to="/login">Log In</Link>
                <Link to="/signup">Sign Up</Link>
              </>
            )}
          </div>

          <span className="copyright">
            © 2026 PlaySpace · Unified Community Sports Facility Platform
          </span>
        </div>
      </footer>
    </div>
  );
}
