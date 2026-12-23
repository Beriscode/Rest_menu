const { initializeApp } = require('firebase/app');
const { getAuth, createUserWithEmailAndPassword } = require('firebase/auth');
const { getFirestore, doc, setDoc } = require('firebase/firestore');

const firebaseConfig = {
  projectId: "my-fine-apps",
  appId: "1:1007386073310:web:ec270b626da2b33da54a4f",
  apiKey: "AIzaSyCwxTp12CJhKoVSpmjNi7n-Ga_wcZXGe6o",
  authDomain: "my-fine-apps.firebaseapp.com"
};

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);

(async () => {
  const email = `testuser_diag_${Date.now()}@example.com`;
  const password = "password123";

  console.log(`Creating user: ${email}...`);
  let userCred;
  try {
    userCred = await createUserWithEmailAndPassword(auth, email, password);
    console.log("User created successfully! UID:", userCred.user.uid);
  } catch (e) {
    console.error("User creation failed:", e.message);
    process.exit(1);
  }

  const uId = userCred.user.uid;

  console.log("Attempting write to /users/" + uId);
  try {
    await setDoc(doc(db, 'users', uId), {
      id: uId,
      email: email,
      role: 'owner'
    });
    console.log("Write to /users successful!");
  } catch (e) {
    console.error("Write to /users failed:", e.message);
  }

  console.log("Attempting write to /organizations/org_main/staff/" + uId);
  try {
    await setDoc(doc(db, 'organizations', 'org_main', 'staff', uId), {
      uid: uId,
      email: email,
      role: 'owner',
      status: 'ACTIVE'
    });
    console.log("Write to staff SUCCESSFUL!");
  } catch (e) {
    console.error("Write to staff FAILED:", e.message);
  }

  process.exit(0);
})();
