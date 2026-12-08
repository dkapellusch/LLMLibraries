<div class="min-h-screen container">
  <header class="mb-6 flex items-center justify-between">
    <h1 class="text-2xl font-bold tracking-tight">Rare Book Library</h1>
    
    <nav>
      <a href="/" class="mr-4 text-muted hover:text-library-accent transition-colors">Home</a>
      <a href="/catalog" class="mr-4 text-muted hover:text-library-accent transition-colors">Catalog</a>
      <a href="/profile" class="mr-4 text-muted hover:text-library-accent transition-colors">Profile</a>
      
      <!-- Auth buttons -->
      <div id="auth-buttons">
        <a href="/login" class="mr-2 text-muted hover:text-library-accent transition-colors">Sign In</a>
        <a href="/register" class="text-muted hover:text-library-accent transition-colors">Register</a>
      </div>
      
      <!-- User menu (shown when logged in) -->
      <div id="user-menu" class="hidden">
        <span class="text-muted mr-2">Welcome, <span id="user-name"></span></span>
        <a href="/logout" class="text-muted hover:text-library-accent transition-colors">Sign Out</a>
      </div>
    </nav>
  </header>
  
  <slot />
  
  <footer class="mt-8 text-center text-sm text-muted">
    <p>Private library application</p>
  </footer>
</div>

<script>
  // Check auth status on load
  async function checkAuth() {
    const response = await fetch('/api/auth', {
      headers: {
        'Content-Type': 'application/json',
      }
    })
    const data = await response.json()
    
    const authButtons = document.getElementById('auth-buttons')
    const userMenu = document.getElementById('user-menu')
    const userName = document.getElementById('user-name')
    
    if (data.authenticated && data.user) {
      authButtons.classList.add('hidden')
      userMenu.classList.remove('hidden')
      userName.textContent = data.user.name || data.user.email.split('@')[0]
    } else {
      authButtons.classList.remove('hidden')
      userMenu.classList.add('hidden')
    }
  }
  
  checkAuth()
</script>
