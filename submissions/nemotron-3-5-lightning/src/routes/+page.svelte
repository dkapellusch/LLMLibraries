<div class="min-h-screen flex items-center justify-center bg-library-dark py-12">
  <div class="bg-white library-card p-8 max-w-md w-full rounded-lg shadow-lg focus-visible">
    <h2 class="text-2xl font-bold tracking-tight mb-4">Sign In</h2>
    
    <form id="login-form" class="space-y-4">
      <div>
        <label class="block text-sm font-medium mb-2">Email</label>
        <input type="email" name="email" id="email" class="input-field" placeholder="Enter your email" required />
      </div>
      
      <div>
        <label class="block text-sm font-medium mb-2">Password</label>
        <input type="password" name="password" id="password" class="input-field" placeholder="Enter your password" required />
      </div>
      
      <button type="submit" form="login-form" class="btn w-full">Sign In</button>
    </form>
    
    <p class="text-center text-muted mt-4">
      Don't have an account? <a href="/register" class="font-medium underline underline-offset-2">Register</a>
    </p>
  </div>
</div>

<script>
  document.getElementById('login-form').addEventListener('submit', async (e) => {
    e.preventDefault()
    const form = e.target as HTMLFormElement
    const formData = new FormData(form)
    const email = formData.get('email') as string
    const password = formData.get('password') as string
    
    const response = await fetch('/api/auth', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ email, password })
    })
    
    const data = await response.json()
    
    if (response.ok) {
      // Store user session
      localStorage.setItem('user', JSON.stringify(data.user))
      alert('Signed in successfully!')
      window.location.href = '/'
    } else {
      alert(data.error || 'Login failed')
    }
  })
</script>
