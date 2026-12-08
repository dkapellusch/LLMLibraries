<div class="min-h-screen py-8">
  <div class="container max-w-2xl mx-auto">
    <div class="card p-8">
      <div class="flex flex-col md:flex-row md:items-start gap-6">
        <!-- Book cover -->
        <div class="md:w-1/3">
          <img src="{coverImage}" alt="{title}" class="h-64 w-full object-cover rounded-lg mb-4">
          <p class="text-sm text-muted">Cover available</p>
        </div>
        
        <!-- Book details -->
        <div>
          <h1 class="text-2xl font-bold tracking-tight mb-2">{title}</h1>
          <p class="text-muted mb-2">{author}</p>
          
          <div class="mb-4">
            <span class="text-library-accent">⭐ {averageRating}/5</span>
            {(totalRatings > 0 ? `(${totalRatings} ratings)` : '')}
          </div>
          
          <p class="text-muted mb-6">{description}</p>
          
          <!-- Genres -->
          <div class="mb-6">
            <span class="text-sm font-medium mb-2">Genres:</span>
            <div class="flex flex-wrap gap-2">
              {#each genres as genre}
                <span class="text-muted text-sm rounded-full px-2 py-1">{genre}</span>
              {/each}
            </div>
          </div>
          
          <!-- Library locations -->
          <div>
            <span class="text-sm font-medium mb-2">Available at:</span>
            <div class="flex flex-wrap gap-2">
              {#each locations as location}
                <div class="flex items-center gap-2 px-3 py-1 rounded-border border library-accent text-sm">
                  <span>{location.name}</span>
                  <span>{location.availableCopies}/{location.totalCopies} copies</span>
                </div>
              {/each}
            </div>
          </div>
          
          {/* Actions */}
          <div class="mt-8 pt-6 border-t">
            {#if user}
              <button id="reserve-btn" class="btn w-full mb-3">
                Reserve this book
              </button>
              <button id="renew-btn" class="btn btn-secondary w-full">
                Renew reservation
              </button>
            {:else}
              <p class="text-muted text-center">Please <a href="/login">sign in</a> to reserve or renew books.</p>
            </div>
          </div>
        </div>
      </div>
    </div>
  </div>
</div>

<script>
  // Get book ID from URL
  const params = new URLSearchParams(window.location.search)
  const bookId = params.get('id') || window.location.pathname.split('/')[3]
  
  // Get user from localStorage
  const user = JSON.parse(localStorage.getItem('user') || '{}')
  
  // Fetch book details
  async function loadBook() {
    try {
      const response = await fetch(`/api/books?search=${bookId}`)
      const data = await response.json()
      
      if (data.books && data.books.length > 0) {
        const book = data.books[0]
        
        document.querySelector('h1').textContent = book.title
        document.querySelector('p')?.remove()
        const authorEl = document.querySelector('p')
        authorEl.textContent = book.author
        
        // Set cover image
        const coverImg = document.querySelector('img')
        if (coverImg) {
          coverImg.src = book.coverImage || '/placeholder-cover.jpg'
        }
        
        // Set rating
        const ratingEl = document.querySelector('span.text-library-accent')
        if (ratingEl) {
          ratingEl.textContent = `${book.averageRating}/5`
        }
        
        // Set ratings count
        const ratingsEl = ratingEl?.nextSibling
        if (ratingsEl) {
          ratingsEl.textContent = `(${book.totalRatings} ratings)`
        }
        
        // Set description
        const descEl = document.querySelector('p.mb-6')
        if (descEl) {
          descEl.textContent = book.description
        }
        
        // Set genres
        const genresContainer = document.querySelector('.flex.gap-2')
        if (genresContainer && book.genres) {
          genresContainer.innerHTML = book.genres.map(g => `<span class="text-muted text-sm rounded-full px-2 py-1">{g}</span>`).join('')
        }
        
        // Set locations
        const locationsContainer = document.querySelector('.flex.flex-wrap.gap-2 .border.library-accent')
        if (locationsContainer && book.locations) {
          // ... render locations
        }
      }
    } catch (error) {
      console.error('Failed to load book:', error)
    }
  }
  
  document.addEventListener('DOMContentLoaded', loadBook)
  
  // Reserve book
  document.getElementById('reserve-btn')?.addEventListener('click', async () => {
    if (!user) {
      window.location.href = '/login'
      return
    }
    
    try {
      const response = await fetch(`/api/reservations`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          bookId: bookId,
          userId: user.id,
        })
      })
      
      const data = await response.json()
      
      if (response.ok) {
        alert('Book reserved successfully!')
        window.location.href = '/reservations'
      } else {
        alert(data.error || 'Failed to reserve book')
      }
    } catch (error) {
      console.error('Reservation error:', error)
      alert('Failed to reserve book')
    }
  })
</script>
