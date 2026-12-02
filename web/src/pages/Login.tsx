import { AuthCard } from './AuthCard'

export default function Login() {
  return <AuthCard title="auth.loginTitle" button="auth.loginButton" endpoint="/auth/login" />
}
