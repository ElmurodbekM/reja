import type { en } from './en'

export const ru: Record<keyof typeof en, string> = {
  'app.loading': 'Загрузка…',
  'app.error': 'Что-то пошло не так',
  'auth.setupTitle': 'Добро пожаловать в reja',
  'auth.setupHint': 'Выберите пароль для защиты рабочего пространства (минимум 8 символов).',
  'auth.setupButton': 'Создать пароль',
  'auth.loginTitle': 'Вход',
  'auth.loginButton': 'Войти',
  'auth.password': 'Пароль',
  'auth.wrongPassword': 'Неверный пароль',
  'auth.passwordTooShort': 'Пароль должен быть не короче 8 символов',
  'today.title': 'Сегодня',
}
