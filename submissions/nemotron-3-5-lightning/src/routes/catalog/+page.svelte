<div class="py-8">
  <div class="container">
    <div class="mb-6">
      <h1 class="text-3xl font-bold tracking-tight mb-2">Book Catalog</h1>
      <p class="text-muted">Discover rare and beautiful books</p>
    </div>
    
    <div class="mb-6 grid-2">
      <div>
        <label class="block text-sm font-medium mb-2">Genre</label>
        <select id="genre-filter" class="input-field w-full">
          <option value="">All Genres</option>
          <option value="Fiction">Fiction</option>
          <option value="Non-Fiction">Non-Fiction</option>
          <option value="Science Fiction">Science Fiction</option>
          <option value="Fantasy">Fantasy</option>
          <option value="Mystery">Mystery</option>
          <option value="Thriller">Thriller</option>
          <option value="Romance">Romance</option>
          <option value="Historical Fiction">Historical Fiction</option>
          <option value="Biography">Biography</option>
          <option value="History">History</option>
          <option value="Philosophy">Philosophy</option>
          <option value="Science">Science</option>
          <option value="Poetry">Poetry</option>
          <option value="Children">Children</option>
          <option value="Young Adult">Young Adult</option>
          <option value="Graphic Novels">Graphic Novels</option>
          <option value="Horror">Horror</option>
          <option value="Self-Help">Self-Help</option>
          <option value="Travel">Travel</option>
          <option value="Cookbooks">Cookbooks</option>
        </select>
      </div>
      
      <div>
        <label class="block text-sm font-medium mb-2">Location</label>
        <select id="location-filter" class="input-field w-full">
          <option value="">All Locations</option>
          <option value="Downtown Library">Downtown Library</option>
          <option value="Riverside Branch">Riverside Branch</option>
          <option value="Hilltop Location">Hilltop Location</option>
          <option value="Rare Book Archive">Rare Book Archive</option>
        </select>
      </div>
    </div>
    
    <div class="mb-6">
      <input type="text" id="search-input" class="input-field" placeholder="Search by title, author, or ISBN..." />
    </div>
    
    <div class="grid-2">
      <!-- Books will be rendered here by JavaScript -->
      <div id="books-grid" class="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
        <p class="text-muted text-center py-12">Loading books...</p>
      </div>
    </div>
  </div>
</div>

<script>
  // Initial book data - will be populated from API
  let allBooks = []
  let currentFilters = {
    genre: '',
    location: '',
    search: ''
  }

  // Fetch books from the database
  async function loadBooks() {
    try {
      const response = await fetch('/api/books', {
        method: 'GET',
        headers: {
          'Content-Type': 'application/json',
        }
      })
      const data = await response.json()
      allBooks = data.books || []
      applyFilters()
    } catch (error) {
      console.error('Failed to load books:', error)
      document.getElementById('books-grid').innerHTML = '<p class="text-center text-red-500">Failed to load books. Please try again later.</p>'
    }
  }

  // Apply filters and render books
  function applyFilters() {
    const filtered = allBooks.filter(book => {
      const matchesGenre = currentFilters.genre 
        ? book.genres && book.genres.includes(currentFilters.genre) 
        : true
      
      const matchesLocation = currentFilters.location
        ? book.locations && book.locations.includes(currentFilters.location)
        : true
      
      const matchesSearch = currentFilters.search
        ? book.title.toLowerCase().includes(currentFilters.search.toLowerCase()) ||
          book.author.toLowerCase().includes(currentFilters.search.toLowerCase()) ||
          book.isbn.includes(currentFilters.search)
        : true
      
      return matchesGenre && matchesLocation && matchesSearch
    })
    
    renderBooks(filtered)
    updateFilterCounts(filtered.length)
  }

  // Render books grid
  function renderBooks(books) {
    const grid = document.getElementById('books-grid')
    
    if (books.length === 0) {
      grid.innerHTML = '<p class="text-center text-muted py-12">No books found matching your criteria.</p>'
      return
    }
    
    grid.innerHTML = books.map((book, index) => `
      <div class="card book-card hover:shadow-md transition-shadow cursor-pointer" 
         onclick="window.location='/book/${book.id}'">
        <img src="${book.coverImage || '/placeholder-cover.jpg'}" 
             alt="${book.title}" 
             class="h-48 w-full object-cover rounded-t-lg mb-3">
        <div class="p-4">
          <h3 class="text-lg font-medium line-clamp-2">${book.title}</h3>
          <p class="text-muted text-sm line-clamp-2">${book.author}</p>
          <p class="text-sm mt-2">
            <span class="text-library-accent">⭐ ${book.averageRating.toFixed(1)}/5</span>
            (${book.totalRatings} ratings)
          </p>
        </div>
      </div>
    `).join('')
  }

  // Update filter counts
  function updateFilterCounts(total) {
    const searchInput = document.getElementById('search-input')
    const genreSelect = document.getElementById('genre-filter')
    const locationSelect = document.getElementById('location-filter')
    
    // Add search debounce
    let searchTimeout
    searchInput.addEventListener('input', () => {
      clearTimeout(searchTimeout)
      searchTimeout = setTimeout(() => {
        currentFilters.search = searchInput.value
        applyFilters()
      }, 300)
    })
    
    genreSelect.addEventListener('change', (e) => {
      currentFilters.genre = e.target.value
      applyFilters()
    })
    
    locationSelect.addEventListener('change', (e) => {
      currentFilters.location = e.target.value
      applyFilters()
    })
    
    // Display info
    const infoDiv = document.createElement('div')
    infoDiv.className = 'mt-4 text-sm text-muted'
    infoDiv.innerHTML = `${total} books${currentFilters.search ? ` matching "${currentFilters.search}"` : ''}${currentFilters.genre ? ` in ${currentFilters.genre}` : ''}${currentFilters.location ? ` at ${currentFilters.location}` : ''}`
    
    // Remove previous info if exists
    const existing = document.querySelector('.filter-info')
    if (existing) existing.remove()
    if (total > 0 || currentFilters.search || currentFilters.genre || currentFilters.location) {
      const grid = document.getElementById('books-grid')
      grid.parentNode.insertBefore(infoDiv, grid)
    }
  }

  // Initialize
  document.addEventListener('DOMContentLoaded', loadBooks)
</script>
