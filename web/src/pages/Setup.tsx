import { AuthCard } from './AuthCard'

export default function Setup() {
  return <AuthCard title="auth.setupTitle" hint="auth.setupHint" button="auth.setupButton" endpoint="/auth/setup" />
}
