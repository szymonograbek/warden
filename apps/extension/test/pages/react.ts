import { createElement as h, useState } from 'react';
import { createRoot } from 'react-dom/client';

function Login() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [sent, setSent] = useState<string | null>(null);
  if (sent) return h('h1', { id: 'sent' }, sent);
  return h('div', { className: 'form' },
    h('h1', null, 'Sign in with React'),
    h('label', null, 'Email', h('input', { type: 'email', value: email, onChange: (event) => setEmail(event.currentTarget.value) })),
    h('label', null, 'Password', h('input', { type: 'password', value: password, onChange: (event) => setPassword(event.currentTarget.value) })),
    h('button', { onClick: () => setSent(`${email}|${password}`) }, 'Sign in'));
}

createRoot(document.getElementById('root')!).render(h(Login));
