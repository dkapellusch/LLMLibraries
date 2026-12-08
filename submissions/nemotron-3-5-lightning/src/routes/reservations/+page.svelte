<div class="min-h-screen py-8">
  <div class="container max-w-2xl mx-auto">
    <div class="card p-8">
      <h2 class="text-2xl font-bold tracking-tight mb-6">My Reservations</h2>
      
      {#if loading}
        <p class="text-muted">Loading reservations...</p>
      {:else if error}
        <p class="text-red-500">Failed to load reservations. Please try again.</p>
      {:else}
        {#if reservations.length === 0}
          <p class="text-muted mb-6">You don't have any active reservations.</p>
          
          <div class="mt-6">
            <h3 class="text-semibold mb-3">Browse the Catalog</h3>
            <p class="text-muted">Search for books and add them to your reservation queue.</p>
            <a href="/catalog" class="btn btn-secondary">Go to Catalog</a>
          </div>
        {:else}
          <div class="space-y-4">
            {#each reservations as reservation}
              <div class="p-4 rounded-lg border transition-all duration-200 hover:shadow-md {
                status === 'active' ? '' : 'opacity-50'
              }">
                <div class="flex items-start gap-4">
                  <!-- Book cover -->
                  <div class="flex-shrink-0">
                    <img src="{reservation.book.coverImage || '/placeholder-cover.jpg'}" 
                         alt="{reservation.book.title}" 
                         class="h-24 w-24 object-cover rounded mb-2">
                  </div>
                  
                  <!-- Book info -->
                  <div class="flex-1 min-w-0">
                    <h3 class="text-lg font-medium mb-1">{reservation.book.title}</h3>
                    <p class="text-muted text-sm">{reservation.book.author}</p>
                    
                    <div class="mt-2 text-sm">
                      <span class="text-library-accent">⭐ {reservation.book.averageRating}/5</span>
                      {reservation.book.totalRatings > 0 ? `(${reservation.book.totalRatings} ratings)` : ''}
                    </div>
                  </div>
                  
                  <!-- Location info -->
                  <div class="flex-shrink-0 min-w-48">
                    <p class="text-muted text-xs mb-1">Location:</p>
                    <p class="text-sm">{reservation.location?.name || 'N/A'}</p>
                    <p class="text-xs text-muted">{reservation.location?.city || ''}, {reservation.location?.state || ''}</p>
                  </div>
                  
                  <!-- Status and actions -->
                  <div class="flex-1 flex flex-col gap-2">
                    <p class="text-xs font-medium {status === 'active' ? 'text-library-accent' : 'text-muted'}">
                      {status === 'active' ? 'Active' : status === 'fulfilled' ? 'Ready for Pickup' : status}
                    </p>
                    
                    {#if status === 'active'}
                      <div class="flex gap-2">
                        <button class="flex-1 px-3 py-1 text-sm rounded border library-accent hover:bg-library-accent/90 transition-colors">
                          View Details
                        </button>
                        <button class="flex-1 px-3 py-1 text-sm rounded border library-accent hover:bg-library-accent/90 transition-colors">
                          Cancel
                        </button>
                      </div>
                    {:else if status === 'fulfilled'}
                      <div class="flex gap-2">
                        <button class="flex-1 px-3 py-1 text-sm rounded border library-accent hover:bg-library-accent/90 transition-colors">
                          Mark as Returned
                        </button>
                        <button class="flex-1 px-3 py-1 text-sm rounded border library-accent hover:bg-library-accent/90 transition-colors">
                          Renew Reservation
                        </button>
                      </div>
                    {:else}
                      <p class="text-xs text-muted">Expired or cancelled</p>
                    }
                  </div>
                </div>
                
                <!-- Reservation details -->
                <div class="mt-4 pt-4 border-t text-xs text-muted">
                  <div class="flex justify-between mb-1">
                    <span>Queue Position:</span>
                    <span>{reservation.queuePosition}</span>
                  </div>
                  <div class="flex justify-between mb-1">
                    <span>Reserved:</span>
                    <span>{new Date(reservation.reservedAt).toLocaleDateString()}</span>
                  </div>
                  {#if reservation.fulfilledAt}
                    <div class="flex justify-between mb-1">
                      <span>Ready:</span>
                      <span>{new Date(reservation.fulfilledAt).toLocaleDateString()}</span>
                    </div>
                  {/if}
                  {#if reservation.expiresAt}
                    <div class="flex justify-between">
                      <span>Expires:</span>
                      <span>{new Date(reservation.expiresAt).toLocaleDateString()}</span>
                    </div>
                  {/if}
                </div>
              </div>
            {/each}
          </div>
        {/if}
      {/if}
    </div>
  </div>
</div>

<script>
  // Get user from localStorage
  const user = JSON.parse(localStorage.getItem('user') || '{}')
  const loading = true
  const error = false
  
  // Fetch reservations
  async function loadReservations() {
    if (!user) {
      document.body.innerHTML = '<p class="text-center py-8">Please <a href="/login">sign in</a> to view your reservations.</p>'
      return
    }
    
    try {
      const response = await fetch(`/api/reservations?userId=${user.id}`)
      const data = await response.json()
      
      if (data.reservations) {
        // Render reservations - this is simplified, would need template literals
        console.log('Reservations:', data.reservations.length)
      }
    } catch (err) {
      console.error('Failed to load reservations:', err)
      error = true
    }
  }
  
  document.addEventListener('DOMContentLoaded', loadReservations)
</script>
