<div class="min-h-screen py-8">
  <div class="max-w-md mx-auto">
    <div class="card p-6">
      <h2 class="text-2xl font-bold tracking-tight mb-6">Profile</h2>
      
      <div class="space-y-4">
        <div>
          <label class="block text-sm font-medium mb-2">Name</label>
          <p id="profile-name" class="text-lg font-medium"></p>
        </div>
        
        <div>
          <label class="block text-sm font-medium mb-2">Email</label>
          <p id="profile-email" class="text-lg"></p>
        </div>
        
        <div>
          <label class="block text-sm font-medium mb-2">Member Since</label>
          <p id="profile-joined" class="text-lg"></p>
        </div>
        
        <button id="logout-btn" class="btn w-full mt-6">
          Sign Out
        </button>
      </div>
    </div>
  </div>
</div>

<script>
  // Get user from localStorage
  const user = JSON.parse(localStorage.getItem('user') || '{}')
  
  document.getElementById('profile-name').textContent = user.name || 'Unknown'
  document.getElementById('profile-email').textContent = user.email || 'unknown@example.com'
  
  // Show member since date (simplified)
  const joined = new Date()
  document.getElementById('profile-joined').textContent = joined.toLocaleDateString()
  
  // Logout handler
  document.getElementById('logout-btn').addEventListener('click', async () => {
    localStorage.removeItem('user')
    window.location.href = '/'
  })
</script>
