import { useState, type FormEvent } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import {
  ArrowRight,
  Eye,
  EyeOff,
  Lock,
  Mail,
  Trophy,
  User,
} from "lucide-react";
import { useAuth } from "../context/AuthContext";

type AccountRole = "player" | "owner";

export function SignUpPage() {
  const navigate = useNavigate();
  const { signup } = useAuth();
  const [searchParams] = useSearchParams();
  const initialRole: AccountRole =
    searchParams.get("role") === "owner" ? "owner" : "player";

  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<AccountRole>(initialRole);
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);

  const [formError, setFormError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setFormError("");

    const trimmedName = fullName.trim();
    if (trimmedName.length < 2) {
      setFormError("Please enter your full name (at least 2 characters).");
      return;
    }

    const trimmedEmail = email.trim();
    if (!trimmedEmail || !trimmedEmail.includes("@")) {
      setFormError("Please enter a valid email address.");
      return;
    }

    if (password.length < 6) {
      setFormError("Password must be at least 6 characters.");
      return;
    }

    if (password !== confirmPassword) {
      setFormError("Passwords do not match.");
      return;
    }

    try {
      setSubmitting(true);
      const user = await signup({
        full_name: trimmedName,
        email: trimmedEmail,
        role,
        password,
      });
      navigate("/", {
        state: {
          authNotice: `Account created! Welcome to PlaySpace, ${user.full_name}.`,
        },
      });
    } catch (err) {
      setFormError(
        err instanceof Error
          ? err.message
          : "Unable to create account. Please try again."
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="auth-page">
      <div className="auth-card">
        <div className="auth-header">
          <span className="auth-badge">
            <Trophy size={15} />
            <span>JOIN PLAYSPACE</span>
          </span>
          <h1>Create your account</h1>
          <p>
            Join as a player looking for courts or a facility owner sharing
            sports spaces.
          </p>
        </div>

        <form className="auth-form" onSubmit={handleSubmit} noValidate>
          <div className="form-field">
            <label>Account Type</label>
            <div className="role-toggle-grid">
              <button
                type="button"
                className={`role-option-btn ${role === "player" ? "active" : ""}`}
                onClick={() => setRole("player")}
              >
                <strong>Player</strong>
                <small>Discover & plan games</small>
              </button>
              <button
                type="button"
                className={`role-option-btn ${role === "owner" ? "active" : ""}`}
                onClick={() => setRole("owner")}
              >
                <strong>Facility Owner</strong>
                <small>List a sports venue</small>
              </button>
            </div>
          </div>

          <div className="form-field">
            <label htmlFor="signup-name">Full Name</label>
            <div className="input-with-icon">
              <User size={16} />
              <input
                id="signup-name"
                type="text"
                placeholder="Enter your full name"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                required
              />
            </div>
          </div>

          <div className="form-field">
            <label htmlFor="signup-email">Email Address</label>
            <div className="input-with-icon">
              <Mail size={16} />
              <input
                id="signup-email"
                type="email"
                placeholder="you@example.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
              />
            </div>
          </div>

          <div className="form-field">
            <label htmlFor="signup-password">Password</label>
            <div className="input-with-icon">
              <Lock size={16} />
              <input
                id="signup-password"
                type={showPassword ? "text" : "password"}
                placeholder="Minimum 6 characters"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
              />
              <button
                type="button"
                className="password-toggle-btn"
                aria-label={showPassword ? "Hide password" : "Show password"}
                onClick={() => setShowPassword((prev) => !prev)}
              >
                {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
              </button>
            </div>
          </div>

          <div className="form-field">
            <label htmlFor="signup-confirm-password">Confirm Password</label>
            <div className="input-with-icon">
              <Lock size={16} />
              <input
                id="signup-confirm-password"
                type={showPassword ? "text" : "password"}
                placeholder="Re-enter your password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                required
              />
            </div>
          </div>

          {formError && <p className="form-error-text">{formError}</p>}

          <button
            type="submit"
            className="auth-submit-btn"
            disabled={submitting}
          >
            <span>{submitting ? "Creating Account..." : "Create Account"}</span>
            <ArrowRight size={16} />
          </button>
        </form>

        <p className="auth-switch-text">
          Already have an account? <Link to="/login">Log in</Link>
        </p>
      </div>
    </div>
  );
}
