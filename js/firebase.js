import { initializeApp } from "firebase/app";
import { getAuth, signInWithEmailAndPassword, onAuthStateChanged, signOut } from "firebase/auth";
import { getFirestore, doc, setDoc, getDoc, collection, getDocs, deleteDoc, onSnapshot } from "firebase/firestore";

// Chaves públicas do app web Firebase (a segurança real vem das Regras do Firestore — ver firestore.rules).
const firebaseConfig = {
  apiKey: "AIzaSyByEEQIPj7Mlxv5qoQUGR8zTUuaZILUQ7M",
  authDomain: "gestaofinanceira-e99b3.firebaseapp.com",
  projectId: "gestaofinanceira-e99b3",
  storageBucket: "gestaofinanceira-e99b3.firebasestorage.app",
  messagingSenderId: "379186488475",
  appId: "1:379186488475:web:b022ec863462a0d92bd23e"
};

let app, auth, db;

try {
    app = initializeApp(firebaseConfig);
    auth = getAuth(app);
    db = getFirestore(app);
} catch (e) {
    console.error("Firebase não inicializado. Verifique as chaves em firebase.js", e);
}

export {
    auth,
    db,
    signInWithEmailAndPassword,
    onAuthStateChanged,
    signOut,
    doc,
    setDoc,
    getDoc,
    collection,
    getDocs,
    deleteDoc,
    onSnapshot
};
