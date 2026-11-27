import json
import os


DB_FILE = "clinic_data.json"


INITIAL_DATA = {
    "doctors": [
        {
            "id": "doc_1",
            "name": "Dr. Ananya Rao",
            "specialty": "Cardiologist",
            "slots": {"10:00 AM": True, "11:30 AM": True, "04:00 PM": True},
        },
        {
            "id": "doc_2",
            "name": "Dr. Vikram Sethi",
            "specialty": "Dermatologist",
            "slots": {"09:30 AM": True, "12:00 PM": True, "03:00 PM": True},
        },
        {
            "id": "doc_3",
            "name": "Dr. Meera Nair",
            "specialty": "General Physician",
            "slots": {"10:30 AM": True, "01:00 PM": True, "04:30 PM": True},
        },
        {
            "id": "doc_4",
            "name": "Dr. Rohan Kulkarni",
            "specialty": "Orthopedic",
            "slots": {"11:00 AM": True, "02:00 PM": True, "05:00 PM": True},
        },
        {
            "id": "doc_5",
            "name": "Dr. Priya Deshmukh",
            "specialty": "Pediatrician",
            "slots": {"09:00 AM": True, "12:30 PM": True, "04:00 PM": True},
        },
        {
            "id": "doc_6",
            "name": "Dr. Kabir Malhotra",
            "specialty": "Dentist",
            "slots": {"10:00 AM": True, "01:30 PM": True, "06:30 PM": True},
        },
    ],
    "appointments": []
}


def load_data():
    if not os.path.exists(DB_FILE):
        save_data(INITIAL_DATA)
        return INITIAL_DATA

    with open(DB_FILE, "r") as file:
        data = json.load(file)

    return data


def save_data(data):
    with open(DB_FILE, "w") as file:
        json.dump(data, file, indent=2)


def clean_phone_number(phone_number):
    phone = str(phone_number)
    clean_phone = ""

    for digit in phone:
        if digit.isdigit():
            clean_phone += digit

    return clean_phone


def normalize_time(time_value):
    clean = str(time_value or "").strip().lower().replace(" ", "").replace(".", ":")
    if clean.startswith("0"):
        clean = clean[1:]
    return clean


def check_doctor_availability(doctor_name):
    data = load_data()
    search_name = doctor_name.lower().strip()

    results = []

    for doctor in data["doctors"]:

        is_all_doctors = search_name in ["all", "all doctors", "doctors", "any"]
        name_matches = search_name in doctor["name"].lower()
        specialty_matches = search_name in doctor["specialty"].lower()

        if is_all_doctors or name_matches or specialty_matches:

            available_slots = []

            for slot, is_available in doctor["slots"].items():
                if is_available:
                    available_slots.append(slot)

            if available_slots:
                message = (
                    f"{doctor['name']}, {doctor['specialty']}, "
                    f"available slots: {', '.join(available_slots)}"
                )
            else:
                message = f"{doctor['name']} has no available slots."

            results.append(message)

    if len(results) > 0:
        return "\n".join(results)

    return "Doctor not found. Please specify a doctor name or specialty."


def book_appointment(phone_number, doctor_name, time_slot, date="Today"):
    clean_phone = clean_phone_number(phone_number)

    if len(clean_phone) < 10:
        return "Invalid phone number. Please ask the caller for a 10-digit phone number."

    data = load_data()

    for doctor in data["doctors"]:

        name_matches = doctor_name.lower() in doctor["name"].lower()
        specialty_matches = doctor_name.lower() in doctor["specialty"].lower()

        if name_matches or specialty_matches:

            for slot in doctor["slots"]:

                if normalize_time(time_slot) == normalize_time(slot):

                    if doctor["slots"][slot] is False:
                        return f"Sorry, {slot} is already booked."

                    doctor["slots"][slot] = False

                    appointment = {
                        "phone_number": clean_phone,
                        "doctor_name": doctor["name"],
                        "specialty": doctor["specialty"],
                        "date": date or "Today",
                        "time_slot": slot,
                        "status": "Confirmed"
                    }

                    data["appointments"].append(appointment)
                    save_data(data)

                    return (
                        f"Appointment confirmed with {doctor['name']} "
                        f"at {slot} for {clean_phone}."
                    )

            return f"{time_slot} is not a valid slot."

    return "Doctor not found."


def cancel_appointment(phone_number):
    clean_phone = clean_phone_number(phone_number)
    data = load_data()

    appointments = data["appointments"]

    for appointment in reversed(appointments):

        same_phone = clean_phone_number(appointment.get("phone_number", "")) == clean_phone
        active_status = appointment.get("status") in ["Confirmed", "Rescheduled"]

        if same_phone and active_status:

            appointment["status"] = "Cancelled"

            for doctor in data["doctors"]:
                if doctor["name"] == appointment["doctor_name"]:
                    for slot in doctor["slots"]:
                        if normalize_time(slot) == normalize_time(appointment["time_slot"]):
                            doctor["slots"][slot] = True
                            break

            save_data(data)

            return (
                f"Appointment with {appointment['doctor_name']} "
                f"at {appointment['time_slot']} has been cancelled."
            )

    return "No active appointment found for this phone number."


def get_patient_appointments(phone_number):
    clean_phone = clean_phone_number(phone_number)

    if len(clean_phone) < 10:
        return "Invalid phone number. Please provide a 10-digit phone number."

    data = load_data()
    patient_appointments = []

    for appointment in data.get("appointments", []):

        saved_phone = clean_phone_number(
            appointment.get("phone_number", "")
        )

        if saved_phone == clean_phone:
            patient_appointments.append(appointment)

    if len(patient_appointments) == 0:
        return f"No appointment records found for {clean_phone}."

    result = "Patient appointment history:\n"

    for index, appointment in enumerate(patient_appointments, start=1):

        status = appointment.get("status", "Confirmed")
        doctor = appointment["doctor_name"]
        specialty = appointment.get("specialty", "")
        time_slot = appointment["time_slot"]
        date = appointment.get("date", "Today")

        result += (
            f"{index}. [{status}] {doctor} "
            f"({specialty}) at {time_slot} on {date}\n"
        )

    return result.strip()


def reschedule_appointment(
    phone_number,
    new_time,
    new_date=None,
    current_doctor=None,
    current_time=None,
    doctor_name=None
):
    clean_phone = clean_phone_number(phone_number)
    data = load_data()

    active_appointments = []

    for appointment in reversed(data["appointments"]):

        saved_phone = clean_phone_number(
            appointment.get("phone_number", "")
        )

        active_status = appointment.get("status") in [
            "Confirmed",
            "Rescheduled"
        ]

        if saved_phone == clean_phone and active_status:
            active_appointments.append(appointment)

    if len(active_appointments) == 0:
        return "No active confirmed or rescheduled appointment found for this phone number."

    existing_appointment = None

    for appointment in active_appointments:

        doctor_matches = (
            not current_doctor
            or current_doctor.strip().lower() in appointment["doctor_name"].lower()
            or current_doctor.strip().lower() in appointment.get("specialty", "").lower()
        )

        time_matches = (
            not current_time
            or normalize_time(current_time) == normalize_time(appointment["time_slot"])
        )

        if doctor_matches and time_matches:
            existing_appointment = appointment
            break

    if existing_appointment is None:
        existing_appointment = active_appointments[0]

    if doctor_name:
        search_doctor = doctor_name.strip().lower()
    else:
        search_doctor = existing_appointment["doctor_name"].lower()

    target_doctor = None

    for doctor in data["doctors"]:

        name_matches = search_doctor in doctor["name"].lower()
        reverse_name_matches = doctor["name"].lower() in search_doctor
        specialty_matches = search_doctor in doctor["specialty"].lower()

        if name_matches or reverse_name_matches or specialty_matches:
            target_doctor = doctor
            break

    if target_doctor is None:
        return (
            f"Doctor '{doctor_name}' was not found. "
            f"Your existing appointment with "
            f"{existing_appointment['doctor_name']} at "
            f"{existing_appointment['time_slot']} remains unchanged."
        )

    matched_slot = None

    for slot in target_doctor["slots"]:

        if normalize_time(new_time) == normalize_time(slot):
            matched_slot = slot
            break

    if matched_slot is None or target_doctor["slots"][matched_slot] is False:

        free_slots = []

        for slot, is_available in target_doctor["slots"].items():
            if is_available:
                free_slots.append(slot)

        if len(free_slots) > 0:
            free_text = ", ".join(free_slots)
        else:
            free_text = "none"

        return (
            f"Sorry, {new_time} is not available with {target_doctor['name']}. "
            f"Your existing appointment with "
            f"{existing_appointment['doctor_name']} at "
            f"{existing_appointment['time_slot']} has NOT been changed or cancelled. "
            f"Available slots for {target_doctor['name']} are: {free_text}."
        )

    old_doctor = existing_appointment["doctor_name"]
    old_slot = existing_appointment["time_slot"]

    for doctor in data["doctors"]:
        if doctor["name"] == old_doctor:
            for slot in doctor["slots"]:
                if normalize_time(slot) == normalize_time(old_slot):
                    doctor["slots"][slot] = True
                    break

    target_doctor["slots"][matched_slot] = False

    existing_appointment["doctor_name"] = target_doctor["name"]
    existing_appointment["specialty"] = target_doctor["specialty"]
    existing_appointment["time_slot"] = matched_slot
    existing_appointment["status"] = "Rescheduled"

    if new_date:
        existing_appointment["date"] = new_date.strip()

    save_data(data)

    date_message = ""

    if existing_appointment.get("date"):
        date_message = f" on {existing_appointment['date']}"

    return (
        f"Appointment rescheduled successfully! Status is now Rescheduled "
        f"with {target_doctor['name']} at {matched_slot}{date_message}. "
        f"Previous slot {old_slot} has been released."
    )