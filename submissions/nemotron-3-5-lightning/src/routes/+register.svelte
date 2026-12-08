<div class="min-h-screen flex items-center justify-center bg-library-dark py-12">
  <div class="bg-white library-card p-8 max-w-md w-full rounded-lg shadow-lg focus-visible">
    <h2 class="text-2xl font-bold tracking-tight mb-4">Register</h2>
    
    <form id="register-form" class="space-y-4" action="/register" method="POST">
      <div>
        <label class="block text-sm font-medium mb-2">Name</label>
        <input type="text" name="name" id="name" class="input-field" placeholder="Enter your name" required />
      </div>
      
      <div>
        <label class="block text-sm font-medium mb-2">Email</label>
        <input type="email" name="email" id="email" class="input-field" placeholder="Enter your email" required />
      </div>
      
      <div>
        <label class="block text-sm font-medium mb-2">Password</label>
        <input type="password" name="password" id="password" class="input-field" placeholder="Enter your password" required />
      </div>
      
      <button type="submit" class="btn w-full">Create Account</button>
    </form>
    
    <p class="text-center text-muted mt-4">
      Already have an account? <a href="/login" class="font-medium underline underline-offset-2">Sign In</a>
    </p>
  </div>
</div>

<script>
  document.getElementById('register-form').addEventListener('submit', async (e) => {
    e.preventDefault()
    const form = e.target as HTMLFormElement
    const formData = new FormData(form)
    const name = formData.get('name') as string
    const email = formData.get('email') as string
    const password = formData.get('password') as string
    
    const response = await fetch('/api/auth', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ email, password, name })
    })
    
    const data = await response.json()
    
    if (response.ok) {
      localStorage.setItem('user', JSON.stringify(data.user))
      alert('Account created successfully!')
      window.location.href = '/'
    } else {
      alert(data.error || 'Registration failed')
    }
  })
</script>
