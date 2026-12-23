import { createApp, h, ref, vModelText, withDirectives } from 'vue';

createApp({
  setup() {
    const email = ref('');
    const password = ref('');
    const bound = (type: string, model: typeof email) => withDirectives(h('input', { type, 'onUpdate:modelValue': (value: string) => (model.value = value) }), [[vModelText, model.value]]);
    return () => h('div', { class: 'form' }, [h('h1', 'Sign in with Vue'), h('label', ['Email', bound('email', email)]), h('label', ['Password', bound('password', password)]), h('button', 'Sign in'), h('output', `${email.value}|${password.value}`)]);
  },
}).mount('#root');
