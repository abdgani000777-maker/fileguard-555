/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: { navy: "#102A43", blueaccent: "#1688D9" },
      fontFamily: { sans: ["Inter", "Poppins", "sans-serif"] }
    }
  },
  plugins: []
};
